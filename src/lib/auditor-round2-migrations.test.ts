import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { KICKOFF_DRIFT_TOLERANCE_MS } from "./engine/forecast-integrity";
import { BET_MAX_SPREAD, KELLY_FRACTION, LINE_AGAINST, MAX_DIVERGENCE, MAX_SPREAD, MAX_STAKE, MIN_EDGE } from "./engine/value-ledger";
import { LEDGER_V2_GENESIS, LEDGER_V2_START } from "./engine/ledger-digest";

// Auditor review 2026-11-09, round 2. The SQL guards mirror pure TS rules; these
// checks fail when one side changes without the other. The behaviour itself was
// exercised on a local Postgres 16 (scripts/db-guards/run.sh).
const sql = (f: string) => readFileSync(`drizzle/migrations/${f}`, "utf8");
const m110 = sql("0110_shadow_prediction_guards.sql");
const m111 = sql("0111_value_bet_paper_entry_rule.sql");
const m112 = sql("0112_ledger_digests_v2.sql");
const m113 = sql("0113_append_only_no_truncate.sql");

describe("auditor round 2 migrations", () => {
  it("each one ends by reloading the PostgREST schema", () => {
    for (const m of [m110, m111, m112, m113]) expect(m.trimEnd().endsWith("NOTIFY pgrst, 'reload schema';")).toBe(true);
  });

  it("0110: shadow settle/void read the fixture and use the same 6h drift as kickoffDriftAccepted", () => {
    expect(KICKOFF_DRIFT_TOLERANCE_MS).toBe(6 * 3600_000);
    expect(m110).toContain("<= 6 * 3600");
    expect(m110).toMatch(/NEW\.winner_team_id IS DISTINCT FROM m\.winner_team_id/);
    expect(m110).toContain("shadow_void_without_reason");
    expect(m110).toContain("btrim(NEW.settle_reason) = ''");
    expect(m110).toMatch(/m\.status = 'cancelled'/);
  });

  it("0110: predictions get a server clock and a derived is_pre_match on INSERT, official winner on resolution", () => {
    expect(m110).toContain("NEW.created_at := now();");
    expect(m110).toContain("NEW.is_pre_match := (m.scheduled_at IS NOT NULL AND now() < m.scheduled_at);");
    expect(m110).toMatch(/BEFORE INSERT OR UPDATE OR DELETE ON public\.predictions/);
    expect(m110).toContain("NEW.actual_winner_team_id IS DISTINCT FROM m.winner_team_id");
    expect(m110).toContain("1e-15"); // engine/metrics.ts EPS
  });

  it("0111: the paper entry rule uses the engine constants", () => {
    expect([MAX_SPREAD, BET_MAX_SPREAD, MAX_DIVERGENCE, MIN_EDGE, MAX_STAKE, KELLY_FRACTION, LINE_AGAINST]).toEqual([0.10, 0.05, 0.15, 0.03, 0.02, 0.25, 0.02]);
    expect(m111).toContain("spread > 0.10 + 1e-9");
    expect(m111).toContain("spread > 0.05 + 1e-9 + slack");
    expect(m111).toContain("abs(p - fair) > 0.15 + slack");
    expect(m111).toContain("move <= -0.02 + 1e-9 - slack");
    expect(m111).toContain("wb := NEW.edge >= 0.03 AND NEW.flag IS NULL;");
    expect(m111).toContain("least(0.02, greatest(0,");
    expect(m111).toContain("* 0.25");
    expect(m111).toContain("NEW.entry_source NOT IN ('live_book', 'odds_tick')");
    expect(m111).toMatch(/GRANT EXECUTE ON FUNCTION public\.value_bet_paper_expected_flag\([^)]*\) TO service_role;/);
  });

  it("0112: v2 seal table starts at LEDGER_V2_START, append-only", () => {
    expect(m112).toContain(`day >= DATE '${LEDGER_V2_START}'`);
    expect(m112).toContain(LEDGER_V2_GENESIS);
    expect(m112).toMatch(/BEFORE UPDATE OR DELETE ON public\.ledger_digests_v2/);
    expect(m112).not.toMatch(/GRANT[^;]*(UPDATE|DELETE|ALL)[^;]*ledger_digests_v2 TO (authenticated|anon)/);
  });

  it("0113: every append-only table loses TRUNCATE and gets a BEFORE TRUNCATE trigger", () => {
    for (const t of ["pregame_opinions", "value_bets_paper", "bank_bets", "shadow_forecasts", "predictions", "ledger_digests",
      "ledger_outcome_digests", "ledger_digests_v2", "market_kickoff_snapshots", "polymarket_odds_ticks", "arena_picks", "arena_coin_grants",
      "fixture_schedule_changes", "cito_webhook_events", "cito_series_vetoes", "cito_map_player_stats", "cito_odds_observations"])
      expect(m113).toContain(`'${t}'`);
    expect(m113).toContain("REVOKE TRUNCATE ON public.%I FROM service_role, authenticated, anon");
    expect(m113).toContain("BEFORE TRUNCATE ON public.%I FOR EACH STATEMENT");
  });
});
