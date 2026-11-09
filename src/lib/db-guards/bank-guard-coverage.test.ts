import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { BANKS } from "@/lib/engine/bankrolls";

// Gestor de Banca, criterion 1: every rule of guard_bank_bet() has a behaviour case that tries to
// violate it (scripts/db-guards/30_bank_bets.sql, run by run.sh / run-pglite.mjs). This test reads
// the LATEST migration that defines the function and fails when a RAISE has fewer labelled cases
// ('bank:<error>:<variant>', checked by expect_err against that exact error) than RAISE sites.
const MIG = join("drizzle", "migrations");
const GUARDS = join("scripts", "db-guards");

function latestGuardMigration(): { file: string; body: string } {
  const files = readdirSync(MIG).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
  const defining = files.filter((f) => /CREATE OR REPLACE FUNCTION public\.guard_bank_bet\(\)/.test(readFileSync(join(MIG, f), "utf8")));
  const file = defining[defining.length - 1]!;
  const sql = readFileSync(join(MIG, file), "utf8");
  const start = sql.indexOf("CREATE OR REPLACE FUNCTION public.guard_bank_bet()");
  const open = sql.indexOf("AS $$", start);
  const close = sql.indexOf("$$;", open + 5);
  return { file, body: sql.slice(open, close) };
}

function raiseSites(body: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of body.matchAll(/RAISE EXCEPTION '([a-z0-9_]+)'/g)) out.set(m[1]!, (out.get(m[1]!) ?? 0) + 1);
  return out;
}

function violationCases(sql: string): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const m of sql.matchAll(/expect_err\('bank:([a-z0-9_]+):([^']+)'/g)) {
    const set = out.get(m[1]!) ?? new Set<string>();
    set.add(m[2]!);
    out.set(m[1]!, set);
  }
  return out;
}

describe("guard_bank_bet behaviour coverage", () => {
  const { file, body } = latestGuardMigration();
  const sites = raiseSites(body);
  const testSql = readFileSync(join(GUARDS, "30_bank_bets.sql"), "utf8");
  const cases = violationCases(testSql);

  it("parses the guard (sanity: the 0130 guard has 27 RAISE sites)", () => {
    expect([...sites.values()].reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(27);
  });

  it(`run.sh / run-pglite.mjs apply the latest guard migration (${file})`, () => {
    const list = readFileSync(join(GUARDS, "migrations.list"), "utf8").split("\n").map((l) => l.trim());
    expect(list).toContain(file.slice(0, 4));
    expect(readFileSync(join(GUARDS, "run.sh"), "utf8")).toContain("30_bank_bets.sql");
    expect(readFileSync(join(GUARDS, "run-pglite.mjs"), "utf8")).toContain("30_bank_bets.sql");
  });

  for (const [code, n] of sites) {
    it(`${code}: ${n} RAISE site(s) -> at least ${n} violation case(s)`, () => {
      expect([...(cases.get(code) ?? [])].length).toBeGreaterThanOrEqual(n);
    });
  }

  it("every variant the rubric names is tried explicitly", () => {
    const has = (code: string, re: RegExp) => [...(cases.get(code) ?? [])].some((v) => re.test(v));
    expect(has("bank_bet_daily_cap", /^v2/)).toBe(true);
    expect(has("bank_bet_daily_cap", /^v3/)).toBe(true);
    expect(has("bank_bet_over_kelly_cap", /^v2/)).toBe(true);
    expect(has("bank_bet_over_kelly_cap", /^v3/)).toBe(true);
    expect(has("bank_bet_stale_entry", /book_31_min/)).toBe(true);
    expect(has("bank_bet_stale_entry", /source_/)).toBe(true);
    expect(has("bank_bet_stale_entry", /unknown_size/)).toBe(true);
    expect(has("bank_bet_below_minimum_stake", /agressiva/)).toBe(true);
    expect(has("bank_bet_below_minimum_stake", /v3/)).toBe(true);
    expect(has("bank_bet_bank_archived", /agressiva-v1/)).toBe(true);
    expect(has("bank_bet_bank_archived", /controlada-v1/)).toBe(true);
    expect(cases.has("bank_bets_bank_check")).toBe(true);
  });

  it("the banks with an 'Apostado hoje' line are exactly the banks whose daily cap the trigger enforces", () => {
    const m = body.match(/IF NEW\.bank IN \(([^)]*)\) THEN\s+SELECT COALESCE\(SUM\(b\.stake\), 0\) INTO dayst/);
    expect(m).not.toBeNull();
    const enforced = [...m![1]!.matchAll(/'([a-z0-9-]+)'/g)].map((x) => x[1]).sort();
    expect(BANKS.filter((b) => b.dailyCap).map((b) => b.id).sort()).toEqual(enforced);
    expect(new Set(BANKS.filter((b) => b.dailyCap).map((b) => b.dailyCap))).toEqual(new Set([0.06]));
    expect(body).toContain("dayst + NEW.stake > 0.06 * bal");
  });

  it("the coverage rule really fails on a guard with an untested rule", () => {
    const extra = raiseSites(body + "\nRAISE EXCEPTION 'bank_bet_new_rule' USING ERRCODE = 'check_violation';");
    const missing = [...extra].filter(([code, n]) => (cases.get(code)?.size ?? 0) < n).map(([code]) => code);
    expect(missing).toEqual(["bank_bet_new_rule"]);
  });
});
