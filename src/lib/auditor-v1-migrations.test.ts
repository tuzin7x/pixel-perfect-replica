import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { paperRow, type EntryBook } from "./value-ledger.server";

// Auditor v1 (rubrica, critério 5 e D2/D3), 2026-11-09. Migrations 0140 (privileges of the
// append-only tables) and 0141 (other side of the book required with a market fair).
const sql = (f: string) => readFileSync(`drizzle/migrations/${f}`, "utf8");
const m113 = sql("0113_append_only_no_truncate.sql");
const m130 = sql("0130_bank_controlada_v3.sql");
const m140 = sql("0140_append_only_grants.sql");
const m141 = sql("0141_value_bet_paper_opp_required.sql");

/** Table names of every `ARRAY[...]` literal of a migration, in order. */
const arrays = (s: string) => [...s.matchAll(/ARRAY\[([^\]]*)\]/g)].map((m) => [...m[1]!.matchAll(/'([a-z0-9_]+)'/g)].map((x) => x[1]!));
const sorted = (xs: readonly string[]) => [...xs].sort();

/** Append-only tables whose rows carry fill-once columns written later by the service role. */
const FILL_ONCE = ["pregame_opinions", "value_bets_paper", "bank_bets", "shadow_forecasts", "predictions", "arena_picks", "cito_webhook_events"];
const APPEND_ONLY = arrays(m113)[0]!;

function srcFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return srcFiles(p);
    return /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f) ? [p] : [];
  });
}
/** Every `.from("<table>")...;` statement of the app code. */
const statements = srcFiles("src").flatMap((f) => {
  const text = readFileSync(f, "utf8");
  return [...text.matchAll(/\.from\(\s*["']([a-z0-9_]+)["']\s*\)/g)].map((m) => {
    const rest = text.slice(m.index! + m[0].length, m.index! + m[0].length + 800);
    // A hash computed inside the row (`createHash(..).update(..)`) is not a table write.
    const chain = rest.split(";")[0]!.replace(/createHash\([^)]*\)\.update\(/g, "createHash().digestOf(");
    return { file: f, table: m[1]!, chain, before: text.slice(Math.max(0, m.index! - 120), m.index!) };
  });
});
const writes = (table: string, op: RegExp) => statements.filter((s) => s.table === table && op.test(s.chain));

describe("0140: privileges of the append-only tables", () => {
  it("the list is exactly the one of 0113 and of the rules file (R22) (a table left out fails)", () => {
    expect(APPEND_ONLY.length).toBe(17);
    const [del, upd] = arrays(m140);
    expect(sorted(del!)).toEqual(sorted(APPEND_ONLY));
    expect(sorted(upd!)).toEqual(sorted(APPEND_ONLY.filter((t) => !FILL_ONCE.includes(t))));
    expect(FILL_ONCE.every((t) => APPEND_ONLY.includes(t))).toBe(true);
    const agents = readFileSync("docs/regras/regras-detalhadas.md", "utf8").split("\n").find((l) => l.startsWith("- Append-only privileges"));
    expect(agents).toBeTruthy();
    for (const t of APPEND_ONLY) expect(agents).toContain("`" + t + "`");
  });

  it("revokes DELETE from every role, every write from authenticated/anon, UPDATE where nothing fills later", () => {
    expect(m140).toContain("REVOKE DELETE ON public.%I FROM service_role, authenticated, anon");
    expect(m140).toContain("REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.%I FROM authenticated'");
    expect(m140).toContain("REVOKE ALL ON public.%I FROM anon'");
    expect(m140).toContain("REVOKE UPDATE ON public.%I FROM service_role");
    expect(m140).not.toMatch(/\bGRANT\b/);
    expect(m140).toContain(`DROP POLICY IF EXISTS "Own arena picks insert" ON public.arena_picks;`);
    for (const p of ["Admins insert", "Admins update", "Admins delete"]) expect(m140).toContain(`DROP POLICY IF EXISTS "${p}" ON public.predictions;`);
    expect(m140.trimEnd().endsWith("NOTIFY pgrst, 'reload schema';")).toBe(true);
  });

  it("no app code deletes from an append-only table, and none updates/upserts one that lost UPDATE", () => {
    for (const t of APPEND_ONLY) expect(writes(t, /\.delete\(/).map((s) => s.file)).toEqual([]);
    for (const t of APPEND_ONLY.filter((x) => !FILL_ONCE.includes(x))) {
      expect(writes(t, /\.update\(/).map((s) => s.file)).toEqual([]);
      // ON CONFLICT DO NOTHING needs only INSERT; DO UPDATE would need the revoked privilege.
      expect(writes(t, /\.upsert\(/).filter((s) => !/ignoreDuplicates:\s*true/.test(s.chain)).map((s) => s.file)).toEqual([]);
    }
  });

  it("every fill-once table that keeps UPDATE really has a writer (else it should lose UPDATE too)", () => {
    for (const t of FILL_ONCE) expect(writes(t, /\.update\(/).length, t).toBeGreaterThan(0);
  });

  it("D3: arena_picks is inserted only through the service role (the authenticated INSERT grant goes)", () => {
    const ins = writes("arena_picks", /\.insert\(/);
    expect(ins.length).toBe(1);
    expect(ins[0]!.file).toMatch(/arena-picks\.functions\.ts$/);
    expect(ins[0]!.before).toContain("supabaseAdmin");
    expect(writes("arena_picks", /\.update\(/).every((s) => /arena-picks\.server\.ts$/.test(s.file))).toBe(true);
  });
});

describe("0141: market fair requires the other side of the book (D2)", () => {
  const fnOf = (s: string) => /CREATE OR REPLACE FUNCTION public\.guard_value_bet_paper_opp\(\)[\s\S]*?END \$\$;/.exec(s)![0];
  const NEW_BLOCK = /\n      IF NEW\.market_fair IS NOT NULL AND NEW\.entry_source IN \('live_book', 'odds_tick'\) THEN\n        RAISE EXCEPTION 'value_bet_paper_missing_opp_side' USING ERRCODE = 'check_violation';\n      END IF;\n      RETURN NEW;\n    END IF;/;

  it("redefines only guard_value_bet_paper_opp, identical to 0130 except the new rule", () => {
    expect(m141.match(/CREATE OR REPLACE FUNCTION/g)?.length).toBe(1);
    expect(m141).not.toMatch(/CREATE TRIGGER|DROP TRIGGER|ALTER TABLE/);
    const f141 = fnOf(m141);
    expect(f141).toMatch(NEW_BLOCK);
    const back = f141.replace(NEW_BLOCK, " RETURN NEW; END IF;").replace(/\s+/g, " ");
    expect(back).toBe(fnOf(m130).replace(/\s+/g, " "));
    expect(m141.trimEnd().endsWith("NOTIFY pgrst, 'reload schema';")).toBe(true);
  });

  it("the TS writer fills entry_opp_* whenever it records a market fair, for both entry sources", () => {
    const now = Date.parse("2026-11-09T20:00:00Z");
    const o = { id: "o", match_id: "m", team1_id: "t1", team2_id: "t2", picked_team_id: "t1", basis: "model", inputs: { probability1: 0.62 } };
    const book = (s2: { ask: number; bid: number }, source: "live_book" | "odds_tick"): EntryBook =>
      ({ s1: { ask: 0.55, bid: 0.53 }, s2, observedAt: new Date(now - 60_000).toISOString(), marketId: "x", source, size1: 100, size2: 100 });
    for (const source of ["live_book", "odds_tick"] as const) {
      for (const s2 of [{ ask: 0.47, bid: 0.45 }, { ask: 0.52, bid: 0.43 }, { ask: 0.6, bid: 0.45 }]) {
        const r = paperRow(o, book(s2, source), now)!;
        expect(r).toBeTruthy();
        expect(r.market_fair === null).toBe(r.entry_opp_ask === null);
        expect(r.market_fair === null).toBe(r.entry_opp_bid === null);
      }
    }
  });
});
