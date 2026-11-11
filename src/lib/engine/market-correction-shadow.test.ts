import { describe, expect, it } from "vitest";
import { isMarketReference, latestMarketQuote, marketCorrectionDraft, MARKET_SHADOW_PARAMS, SHADOW_MARKET_CORRECTION_VERSION } from "./market-correction-shadow";
import { SHADOW_CHALLENGERS, SHADOW_CHAMPION } from "./shadow-forecast";
import type { CloseQuote } from "./market-close";

const NOW = Date.parse("2026-11-09T12:00:00Z");
const fixture = { id: "m", status: "upcoming", scheduled_at: "2026-11-09T18:00:00Z", format: "BO3", team1_id: "A", team2_id: "B" };
const tick = (minAgo: number, b: Partial<CloseQuote> = {}): CloseQuote => ({
  id: 1000 - minAgo, match_id: "m", observed_at: new Date(NOW - minAgo * 60_000).toISOString(), tradeable: true,
  team1_id: "A", team2_id: "B", team1_ask: 0.62, team1_bid: 0.58, team2_ask: 0.42, team2_bid: 0.38, ...b,
});

describe("market-correction-v1/beta0 shadow", () => {
  it("is registered as a challenger, flagged as a market reference, with β frozen at 0", () => {
    expect(SHADOW_CHALLENGERS).toContain(SHADOW_MARKET_CORRECTION_VERSION);
    expect(SHADOW_MARKET_CORRECTION_VERSION).toBe("market-correction-v1/beta0");
    expect(isMarketReference(SHADOW_MARKET_CORRECTION_VERSION)).toBe(true);
    expect(isMarketReference(SHADOW_CHAMPION)).toBe(false);
    expect(MARKET_SHADOW_PARAMS.correction).toEqual({ beta: 0, intercept: 0 });
  });
  it("records the no-margin market price of the latest fresh tick (β = 0 moves nothing) with the top 3 terms", () => {
    const elo = { team1_id: "A", team2_id: "B", team1_prob: 0.7, created_at: new Date(NOW - 3600_000).toISOString() };
    const d = marketCorrectionDraft(fixture, [tick(20), tick(5, { team1_ask: 0.66, team1_bid: 0.64, team2_ask: 0.36, team2_bid: 0.34 })], elo, NOW)!;
    expect(d.model_version).toBe(SHADOW_MARKET_CORRECTION_VERSION);
    expect(d.team1_prob).toBeCloseTo(0.65, 6);
    expect(d.chosen_team_id).toBe("A");
    expect(d.data_cutoff_at).toBe(new Date(NOW - 5 * 60_000).toISOString());
    expect(Date.parse(d.data_cutoff_at)).toBeLessThanOrEqual(NOW);
    const inp = d.inputs as any;
    expect(inp.oddsUsed).toBe(true);
    expect(inp.neverPick).toBe(true);
    expect(inp.deltaVsMarketPp).toBe(0);
    expect(inp.model).toEqual({ version: SHADOW_CHAMPION, p1: 0.7 });
    expect(inp.topFactors).toHaveLength(3);
    expect(inp.topFactors[0].name).toMatch(/mercado/);
    expect(inp.topFactors[1].logitContribution).toBe(0);
  });
  it("orients a tick with swapped team slots and a swapped Elo row", () => {
    const elo = { team1_id: "B", team2_id: "A", team1_prob: 0.3, created_at: new Date(NOW - 60_000).toISOString() };
    const d = marketCorrectionDraft(fixture, [tick(5, { team1_id: "B", team2_id: "A" })], elo, NOW)!;
    expect(d.team1_prob).toBeCloseTo(1 - 0.6 / (0.6 + 0.4), 6);
    expect((d.inputs as any).model.p1).toBeCloseTo(0.7, 6);
  });
  it("uses only pre-kickoff books observed before the recording time, <= 30 min old, real on both sides", () => {
    expect(marketCorrectionDraft(fixture, [tick(31)], null, NOW)).toBeNull();
    expect(marketCorrectionDraft(fixture, [tick(-1)], null, NOW)).toBeNull();            // observed after now
    expect(marketCorrectionDraft(fixture, [tick(5, { tradeable: false })], null, NOW)).toBeNull();
    expect(marketCorrectionDraft(fixture, [tick(5, { team2_ask: 0.6, team2_bid: 0.3 })], null, NOW)).toBeNull();
    expect(marketCorrectionDraft(fixture, [tick(5, { team2_id: "C" })], null, NOW)).toBeNull();
    const soon = { ...fixture, scheduled_at: new Date(NOW + 2 * 60_000).toISOString() };
    expect(latestMarketQuote(soon, [tick(-2)], NOW + 3 * 60_000)).toBeNull();          // tick at kickoff never counts
    expect(latestMarketQuote(soon, [tick(-1)], NOW + 3 * 60_000)).not.toBeNull();
  });
  it("records only eligible fixtures inside T-24h, and an Elo row recorded later is ignored", () => {
    expect(marketCorrectionDraft({ ...fixture, format: "BO2" }, [tick(5)], null, NOW)).toBeNull();
    expect(marketCorrectionDraft({ ...fixture, scheduled_at: "2026-11-10T13:00:00Z" }, [tick(5)], null, NOW)).toBeNull();
    const late = { team1_id: "A", team2_id: "B", team1_prob: 0.7, created_at: new Date(NOW + 60_000).toISOString() };
    const d = marketCorrectionDraft(fixture, [tick(5)], late, NOW)!;
    expect((d.inputs as any).model.p1).toBeNull();
    expect(d.coverage).toMatchObject({ modelAvailable: false });
  });
  // Owner decision 2026-11-11 (pre-registered): a same-day delay keeps the market reference.
  it("also records a postponed fixture with a known time, marked in the coverage; nothing else changes", () => {
    const delayed = { ...fixture, status: "postponed" };
    const d = marketCorrectionDraft(delayed, [tick(5)], null, NOW)!;
    const same = marketCorrectionDraft(fixture, [tick(5)], null, NOW)!;
    expect(d.model_version).toBe(SHADOW_MARKET_CORRECTION_VERSION);
    expect(d.team1_prob).toBe(same.team1_prob);
    expect(d.hashInput).toBe(same.hashInput);
    expect(d.coverage).toEqual({ ...same.coverage, fixtureStatus: "postponed" });
    expect(same.coverage).not.toHaveProperty("fixtureStatus");
    // Same other rules: a stale book, a kickoff in the past or beyond 24 h, no time, other statuses.
    expect(marketCorrectionDraft(delayed, [tick(31)], null, NOW)).toBeNull();
    expect(marketCorrectionDraft({ ...delayed, scheduled_at: "2026-11-09T11:00:00Z" }, [tick(5)], null, NOW)).toBeNull();
    expect(marketCorrectionDraft({ ...delayed, scheduled_at: "2026-11-10T13:00:00Z" }, [tick(5)], null, NOW)).toBeNull();
    expect(marketCorrectionDraft({ ...delayed, scheduled_at: null }, [tick(5)], null, NOW)).toBeNull();
    for (const status of ["live", "finished", "cancelled"])
      expect(marketCorrectionDraft({ ...fixture, status }, [tick(5)], null, NOW)).toBeNull();
  });
});
