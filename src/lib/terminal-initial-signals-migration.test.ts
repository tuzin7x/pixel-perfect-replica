import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyMigration, sqlStatements } from "./migration-columns";
import { INITIAL_SIGNAL_MIN_MOVE, INITIAL_SIGNAL_VERSION } from "@/features/terminal/lib/terminal-initial-signal";
import { QUOTE_STALE_MS } from "./polymarket/market-data";

// Static contract checks complement the actual SQL/roles proof in
// scripts/db-guards/cases/terminal-signals-0182.mjs; neither proves a remote migration applied.
const sql = readFileSync("drizzle/migrations/0182_terminal_initial_signals.sql", "utf8");
const statements = sqlStatements(sql).map((statement) => statement.replace(/\s+/g, " ").trim());
const table = "terminal_initial_signals";

describe("0182 prospective Terminal signal development migration", () => {
  it("runs its behavioral proof in the existing CI harness and propagates failure", () => {
    expect(readFileSync("scripts/db-guards/run-pglite.mjs", "utf8")).toContain(
      'await import("./cases/terminal-signals-0182.mjs")',
    );
    expect(readFileSync("scripts/db-guards/cases/terminal-signals-0182.mjs", "utf8")).toMatch(
      /if \(failed\) throw new Error/,
    );
  });
  it("creates exactly the agreed immutable observation schema, including provenance", () => {
    const schema = new Map<string, Set<string>>();
    applyMigration(schema, sql);
    expect([...schema.keys()]).toEqual([table]);
    expect([...schema.get(table)!].sort()).toEqual(
      [
        "condition_id",
        "match_id",
        "market_id",
        "scheduled_at",
        "market_start_at",
        "format",
        "team1_id",
        "team2_id",
        "selected_team_id",
        "outcome",
        "book_price",
        "score",
        "rule_version",
        "observed_at",
        "recorded_at",
        "opening_tick_id",
        "quote_tick_id",
        "opening_team1_mid",
        "opening_team2_mid",
        "quote_team1_mid",
        "quote_team2_mid",
        "source_id",
        "source_url",
        "fetched_at",
      ].sort(),
    );
    expect(sql).toContain(
      "condition_id text PRIMARY KEY CHECK (condition_id ~ '^0x[0-9a-f]{64}$')",
    );
    expect(sql).toContain("NEW.recorded_at := clock_timestamp();");
    expect(sql).not.toMatch(/GENERATED|serial|uuid_generate|gen_random_uuid/i);
  });

  it("preserves referenced history using RESTRICT and never cascades a deletion", () => {
    const references = [...sql.matchAll(/REFERENCES public\.([a-z_]+)\(id\) ON DELETE ([A-Z]+)/g)];
    expect(references.map((match) => [match[1], match[2]])).toEqual([
      ["matches", "RESTRICT"],
      ["teams", "RESTRICT"],
      ["teams", "RESTRICT"],
      ["teams", "RESTRICT"],
      ["polymarket_odds_ticks", "RESTRICT"],
      ["polymarket_odds_ticks", "RESTRICT"],
    ]);
  });

  it("contains no backfill or DDL altering an existing table, policy or function", () => {
    expect(
      statements.filter((statement) => /^(INSERT|UPDATE|DELETE|TRUNCATE|DROP)\b/i.test(statement)),
    ).toEqual([]);
    expect(sql).not.toMatch(/CREATE OR REPLACE|DROP POLICY|ALTER POLICY/);
    const alterations = statements.filter((statement) => /^ALTER TABLE\b/i.test(statement));
    expect(alterations).toEqual([`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY`]);
    expect(statements.filter((statement) => /^CREATE FUNCTION\b/i.test(statement))).toHaveLength(1);
    expect(statements.filter((statement) => /^CREATE TABLE\b/i.test(statement))).toHaveLength(1);
    expect(sql.trimEnd().endsWith("NOTIFY pgrst, 'reload schema';")).toBe(true);
  });

  it("reuses the actual 0180 immutable guards and revokes Supabase's service default grants", () => {
    expect(sql).toMatch(
      /BEFORE UPDATE OR DELETE ON public\.terminal_initial_signals\s+FOR EACH ROW EXECUTE FUNCTION public\.wallet_prevent_mutation\(\)/,
    );
    expect(sql).toMatch(
      /BEFORE TRUNCATE ON public\.terminal_initial_signals\s+FOR EACH STATEMENT EXECUTE FUNCTION public\.wallet_prevent_truncate\(\)/,
    );
    expect(statements).toContain(
      `REVOKE ALL ON TABLE public.${table} FROM PUBLIC, anon, authenticated, service_role`,
    );
    expect(statements).toContain(`GRANT SELECT, INSERT ON TABLE public.${table} TO service_role`);
    expect(statements).toContain(`GRANT SELECT ON TABLE public.${table} TO authenticated`);
    expect(statements.filter((statement) => /^GRANT\b/i.test(statement))).toHaveLength(3);
    expect(sql).toContain(
      "FOR SELECT TO authenticated USING ((SELECT public.has_role(auth.uid(), 'admin')))",
    );
    expect(sql).not.toMatch(/FOR (INSERT|UPDATE|DELETE|ALL) TO authenticated|USING\s*\(true\)/i);
  });

  it("keeps SQL thresholds and normalized score aligned with the TS rule", () => {
    expect(INITIAL_SIGNAL_VERSION).toBe("initial-price-v1");
    expect(INITIAL_SIGNAL_MIN_MOVE).toBe(0.07);
    expect(QUOTE_STALE_MS).toBe(120_000);
    expect(sql).toContain("movement + 1e-9 < 0.07");
    expect(sql).toContain("round(movement, 9)");
    expect(sql).toContain("round(least(100, round(movement, 9) * 1000))::smallint");
    expect(sql.match(/interval '120 seconds'/g)).toHaveLength(3);
  });

  it("registers the derived provenance and both administrative/append-only audit lists", () => {
    expect(readFileSync("src/lib/provenance-schema.test.ts", "utf8")).toContain(
      "terminal_initial_signals:",
    );
    expect(readFileSync("src/lib/admin-only-tables.test.ts", "utf8")).toContain(
      '"terminal_initial_signals"',
    );
    expect(readFileSync("scripts/db-guards/verify-append-only-grants.sql", "utf8")).toContain(
      "('terminal_initial_signals', false)",
    );
    const rules = readFileSync("docs/regras/regras-detalhadas.md", "utf8");
    const section = rules.slice(rules.indexOf("### R22"), rules.indexOf("### R23"));
    expect(section).toContain("`terminal_initial_signals`");
  });
});
