import { describe, expect, it } from "vitest";
import { LINE_AGAINST, LATE_WINDOW_SAFETY_MS, POLYMARKET_TAKER_FEE_RATE, clvNet, edgeNet, inLateWindow, lineAgainst, lineGuardApplies, lineMove,
  meetsMinEdge, minOddsFor, minOddsNetFor, netAsk, paperClvSummary, paperEntry, policyOf, referenceMid, takerFeePerShare, unitPnl, unitPnlNet,
  valueGuard } from "./value-ledger";

describe("Polymarket taker fee (sports_fees_v2: 0,05 x p x (1 - p) per share)", () => {
  it("is 2,5% of the stake at p = 0,5 and symmetric", () => {
    expect(POLYMARKET_TAKER_FEE_RATE).toBe(0.05);
    expect(takerFeePerShare(0.5)).toBeCloseTo(0.0125, 12);
    expect(takerFeePerShare(0.5) / 0.5).toBeCloseTo(0.025, 12);
    expect(takerFeePerShare(0.2)).toBeCloseTo(takerFeePerShare(0.8), 12);
    expect(takerFeePerShare(0.2)).toBeCloseTo(0.008, 12);
    expect(Number.isNaN(takerFeePerShare(0))).toBe(true);
    expect(Number.isNaN(takerFeePerShare(1.2))).toBe(true);
    expect(netAsk(0.5)).toBeCloseTo(0.5125, 12);
  });
  it("edgeNet = p / (ask + fee) - 1, always below the gross edge", () => {
    expect(edgeNet(0.6, 0.5)).toBeCloseTo(0.6 / 0.5125 - 1, 12);
    expect(edgeNet(0.6, 0.5)!).toBeLessThan(paperEntry(0.6, 0.5)!.edge);
    // A 4% gross edge at 0,5 is ~1,5% after the fee.
    expect(edgeNet(0.52, 0.5)!).toBeCloseTo(0.0146, 3);
    expect(edgeNet(0.6, 0)).toBeNull();
    expect(edgeNet(1, 0.5)).toBeNull();
    expect(paperEntry(0.6, 0.5)!.edgeNet).toBeCloseTo(edgeNet(0.6, 0.5)!, 12);
  });
  it("net P&L and net CLV pay the fee at entry; void stays 0", () => {
    expect(unitPnlNet("won", 0.5)).toBeCloseTo(1 / 0.5125 - 1, 12);
    expect(unitPnlNet("won", 0.5)).toBeLessThan(unitPnl("won", 0.5));
    expect(unitPnlNet("lost", 0.5)).toBe(-1);
    expect(unitPnlNet("void", 0.5)).toBe(0);
    expect(clvNet(0.5, 0.55)).toBeCloseTo(0.55 / 0.5125 - 1, 12);
    expect(clvNet(0.5, 0.5)!).toBeLessThan(0);
    expect(clvNet(0, 0.5)).toBeNull();
  });
  it("the existing paper rule stays gross (would_bet unchanged by the fee)", () => {
    // Gross edge 4% passes; net edge ~1,5% would not, and must not change the verdict.
    expect(paperEntry(0.52, 0.5, { spread: 0.02, marketFair: 0.5 })).toMatchObject({ wouldBet: true, flag: null });
  });
});

describe("one value rule: EV >= 3% <=> odd >= 1,03 / p", () => {
  it("minOddsFor agrees with the paper rule at the boundary (the old 1/(p - 0,03) did not)", () => {
    for (const p of [0.35, 0.5, 0.6, 0.72]) {
      const m = minOddsFor(p)!;
      expect(m).toBeCloseTo(1.03 / p, 12);
      expect(paperEntry(p, 1 / (m * 1.0005))!.wouldBet).toBe(true);
      expect(paperEntry(p, 1 / (m * 0.9995))!.wouldBet).toBe(false);
    }
    // p = 0,60: odd 1,73 is value (EV +3,8%) although the old desk minimum was 1/0,57 = 1,754.
    expect(meetsMinEdge(0.6 * 1.73 - 1)).toBe(true);
    expect(1.73).toBeLessThan(1 / (0.6 - 0.03));
    expect(meetsMinEdge(0.6 * 1.7 - 1)).toBe(false);
    expect(meetsMinEdge(null)).toBe(false);
    expect(minOddsFor(0)).toBeNull();
  });
  it("minOddsNetFor is the odd where the net edge is exactly 3%", () => {
    for (const p of [0.35, 0.5, 0.6, 0.72]) {
      const m = minOddsNetFor(p)!;
      expect(edgeNet(p, 1 / m)).toBeCloseTo(0.03, 9);
      expect(m).toBeGreaterThan(minOddsFor(p)!);
    }
    expect(minOddsNetFor(1)).toBeNull();
  });
});

describe("line movement guard (2 pp against the pick)", () => {
  it("measures the picked side's mid move since the pick", () => {
    expect(lineMove(0.55, 0.52)).toBeCloseTo(-0.03, 12);
    expect(lineMove(null, 0.52)).toBeNull();
    expect(LINE_AGAINST).toBe(0.02);
    expect(lineAgainst(-0.02)).toBe(true);
    expect(lineAgainst(-0.0199)).toBe(false);
    expect(lineAgainst(0.05)).toBe(false);
    expect(lineAgainst(null)).toBe(false);
  });
  it("flags only when asked (late_window), after spread and divergence", () => {
    const g = { spread: 0.02, marketFair: 0.55, lineMove: -0.03 };
    expect(valueGuard(0.6, { ...g, lineGuard: true })).toBe("line_against");
    expect(valueGuard(0.6, { ...g, lineGuard: false })).toBeNull();
    expect(valueGuard(0.6, { ...g, spread: 0.08, lineGuard: true })).toBe("spread");
    expect(valueGuard(0.8, { ...g, lineGuard: true })).toBe("divergence");
    expect(paperEntry(0.6, 0.5, { ...g, lineGuard: true })).toMatchObject({ flag: "line_against", wouldBet: false, kellyStake: 0 });
    expect(paperEntry(0.6, 0.5, { ...g, lineMove: 0.04, lineGuard: true })).toMatchObject({ flag: null, wouldBet: true });
    expect(lineGuardApplies("late_window")).toBe(true);
    expect(lineGuardApplies("first_sight")).toBe(false);
  });
  it("reads the reference mid frozen with the pick only when it was executable", () => {
    expect(referenceMid({ referenceQuote: { bestAsk: 0.56, bestBid: 0.54, capturedAt: "2026-11-09T10:00:00Z" } }))
      .toEqual({ mid: 0.55, at: "2026-11-09T10:00:00Z" });
    expect(referenceMid({ referenceQuote: { bestAsk: 0.7, bestBid: 0.4, capturedAt: "x" } })).toBeNull();
    expect(referenceMid({ referenceQuote: null })).toBeNull();
    expect(referenceMid(null)).toBeNull();
  });
});

describe("entry policies", () => {
  const kick = Date.parse("2026-11-09T18:00:00Z");
  it("late window is T-90 to T-30 min (recorder keeps a 3-min margin at T-30)", () => {
    expect(inLateWindow(kick, kick - 90 * 60_000)).toBe(true);
    expect(inLateWindow(kick, kick - 30 * 60_000)).toBe(true);
    expect(inLateWindow(kick, kick - 91 * 60_000)).toBe(false);
    expect(inLateWindow(kick, kick - 29 * 60_000)).toBe(false);
    expect(inLateWindow(kick, kick - 31 * 60_000, LATE_WINDOW_SAFETY_MS)).toBe(false);
    expect(inLateWindow(kick, kick - 34 * 60_000, LATE_WINDOW_SAFETY_MS)).toBe(true);
  });
  it("rows without a policy are first sight", () => {
    expect(policyOf({})).toBe("first_sight");
    expect(policyOf({ entry_policy: null })).toBe("first_sight");
    expect(policyOf({ entry_policy: "late_window" })).toBe("late_window");
  });
  it("CLV summary: the official counter is first sight only; late window is a separate series", () => {
    const row = (over: object) => ({ clv: 0.04, would_bet: true, outcome: "won", entry_source: "live_book", market_fair: 0.5,
      entry_ask: 0.5, closing_fair: 0.52, ...over });
    const s = paperClvSummary([row({}), row({ entry_policy: "first_sight", clv: 0.02 }), row({ entry_policy: "late_window", clv: -0.1 })]);
    expect(s.bets.n).toBe(2);
    expect(s.bets.mean).toBeCloseTo(0.03, 12);
    expect(s.bets.netMean).toBeCloseTo(0.52 / 0.5125 - 1, 12);
    expect(s.entries).toBe(2);
    expect(s.late.bets.n).toBe(1);
    expect(s.late.bets.mean).toBeCloseTo(-0.1, 12);
    expect(s.late.entries).toBe(1);
  });
});
