import { describe, expect, it } from "vitest";
import { clv, closingFair, executableSide, marketFair1, paperClvSummary, paperCoverage, paperEntry, pickedSideProbability, unitPnl } from "./value-ledger";

describe("value ledger", () => {
  it("accepts only a two-sided book with spread <= 0.10", () => {
    expect(executableSide({ ask: 0.55, bid: 0.50 })).toMatchObject({ ask: 0.55, bid: 0.50 });
    expect(executableSide({ ask: 0.95, bid: 0.05 })).toBeNull();      // empty overnight book
    expect(executableSide({ ask: 0.55, bid: null })).toBeNull();
    expect(executableSide({ ask: 0.50, bid: 0.55 })).toBeNull();      // crossed
  });
  it("computes edge, 1/4 Kelly capped at 2% and the 3% bet threshold", () => {
    const e = paperEntry(0.60, 0.50)!;                  // odds 2.0, edge +20%
    expect(e.edge).toBeCloseTo(0.2);
    expect(e.kellyStake).toBeCloseTo(0.02);             // 1/4 * 0.2 = 0.05 -> capped
    expect(e.wouldBet).toBe(true);
    const small = paperEntry(0.52, 0.51)!;               // edge ~ +1.96%
    expect(small.wouldBet).toBe(false);
    expect(small.kellyStake).toBe(0);                    // below the 3% bar: not a bet, no stake
    expect(paperEntry(0.40, 0.50)).toMatchObject({ kellyStake: 0, wouldBet: false });
  });
  it("closing value: buying below the closing fair price is positive", () => {
    expect(closingFair({ ask: 0.62, bid: 0.58 })).toBeCloseTo(0.60);
    expect(clv(0.55, 0.60)!).toBeCloseTo(0.0909, 3);
    expect(clv(0.65, 0.60)!).toBeLessThan(0);
  });
  it("profit per unit at the entry ask", () => {
    expect(unitPnl("won", 0.5)).toBeCloseTo(1);
    expect(unitPnl("lost", 0.5)).toBe(-1);
    expect(unitPnl("void", 0.5)).toBe(0);
  });
  it("orients the frozen probability to the picked side", () => {
    const o = { team1_id: "a", team2_id: "b", inputs: { probability1: 0.7 } };
    expect(pickedSideProbability({ ...o, picked_team_id: "a" })).toBeCloseTo(0.7);
    expect(pickedSideProbability({ ...o, picked_team_id: "b" })).toBeCloseTo(0.3);
    expect(pickedSideProbability({ ...o, picked_team_id: "x" })).toBeNull();
    expect(pickedSideProbability({ ...o, picked_team_id: null })).toBeNull();
  });
  it("live-book guards: wide spread or > 15 pp disagreement with the market never bets", () => {
    expect(paperEntry(0.6, 0.5, { spread: 0.02, marketFair: 0.52 })).toMatchObject({ wouldBet: true, flag: null });
    expect(paperEntry(0.6, 0.5, { spread: 0.08, marketFair: 0.52 })).toMatchObject({ wouldBet: false, kellyStake: 0, flag: "spread" });
    expect(paperEntry(0.62, 0.38, { spread: 0.02, marketFair: 0.40 })).toMatchObject({ wouldBet: false, kellyStake: 0, flag: "divergence" });
    expect(paperEntry(0.6, 0.5, { spread: 0.02, marketFair: null })).toMatchObject({ wouldBet: false, flag: "divergence" });
  });
  it("normalises both midpoints into the side-1 fair probability", () => {
    expect(marketFair1({ ask: 0.62, bid: 0.58 }, { ask: 0.42, bid: 0.38 })).toBeCloseTo(0.6);
    expect(marketFair1({ ask: 0.62, bid: 0.58 }, { ask: 0.95, bid: 0.05 })).toBeNull();
  });
  it("CLV summary counts only live-book, non-void entries and separates bets", () => {
    const base = { entry_source: "live_book", market_fair: 0.5, outcome: null, would_bet: true };
    const r = paperClvSummary([
      { ...base, clv: 0.1 },
      { ...base, clv: -0.02, would_bet: false },
      { ...base, clv: 0.3, entry_source: "pick_quote", market_fair: null },   // stale quote: never evidence
      { ...base, clv: -0.06, outcome: "void" },                               // cancelled: never evidence
      { ...base, clv: null },                                                 // not closed yet
    ]);
    expect(r.all).toMatchObject({ n: 2 });
    expect(r.all.mean).toBeCloseTo(0.04);
    expect(r.bets).toMatchObject({ n: 1, mean: 0.1 });
    expect(r.entries).toBe(3);
    expect(r.betEntries).toBe(2);
  });
  it("paper coverage explains every official pick without an entry", () => {
    const c = paperCoverage([
      { hasPaper: true, status: "finished", ticks: 9 },
      { hasPaper: false, status: "upcoming", ticks: 0 },
      { hasPaper: false, status: "postponed", ticks: 4 },
      { hasPaper: false, status: "finished", ticks: 3 },
    ]);
    expect(c).toMatchObject({ n: 4, covered: 1, share: 0.25, missing: { noMarket: 1, postponedOrCancelled: 1, noExecutablePrice: 1 } });
  });
});
