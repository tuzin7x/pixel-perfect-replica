import { describe, expect, it } from "vitest";
import { ACTIVE_BANKS, bankPnl, bankStake, bankState } from "./bankrolls";

describe("bankStake", () => {
  const e = (ask: number, kelly = 0.02, edge = 0.1) => ({ entryAsk: ask, kellyStake: kelly, edge });
  it("aggressive: at least US$ 10, 20% of the available balance above that", () => {
    expect(bankStake("agressiva-v1", 50, e(0.6))).toBe(10);
    expect(bankStake("agressiva-v1", 200, e(0.6))).toBe(40);
    expect(bankStake("agressiva-v1", 12, e(0.6))).toBe(10);
    expect(bankStake("agressiva-v1", 9.99, e(0.6))).toBeNull();     // cannot reach the minimum
  });
  it("both banks need decimal odds >= 1.50 (ask <= 0.6667)", () => {
    expect(bankStake("agressiva-v1", 50, e(0.70))).toBeNull();       // odds 1.43
    expect(bankStake("agressiva-v1", 50, e(2 / 3))).toBe(10);        // exactly 1.50
  });
  it("controlled: 1/4-Kelly fraction of the balance, only with value", () => {
    expect(bankStake("controlada-v1", 50, e(0.5, 0.02))).toBe(1);
    expect(bankStake("controlada-v1", 50, e(0.5, 0, -0.05))).toBeNull();
    expect(bankStake("controlada-v1", 10, e(0.5, 0.02))).toBeNull(); // US$ 0.20 < 0.50 minimum
  });
});

describe("bankState", () => {
  it("derives balance, open exposure, ROI and drawdown from the bets only", () => {
    const bets = [
      { stake: 10, outcome: "won" as const, pnl: bankPnl("won", 10, 0.5), recordedAt: "1" },   // +10
      { stake: 12, outcome: "lost" as const, pnl: bankPnl("lost", 12, 0.6), recordedAt: "2" }, // -12
      { stake: 10, outcome: null, pnl: null, recordedAt: "3" },
    ];
    const s = bankState("agressiva-v1", bets);
    expect(s).toMatchObject({ balance: 48, open: 10, available: 38, won: 1, lost: 1, staked: 22, broken: false });
    expect(s.roi!).toBeCloseTo(-2 / 22);
    expect(s.peak).toBe(60);
    expect(s.maxDrawdown).toBeCloseTo(0.2);
  });
  it("void returns the stake; a bank below its minimum with nothing open is broken", () => {
    expect(bankPnl("void", 10, 0.5)).toBe(0);
    const s = bankState("agressiva-v1", [{ stake: 45, outcome: "lost", pnl: -45, recordedAt: "1" }]);
    expect(s).toMatchObject({ balance: 5, broken: true });
  });
  it("never stakes more than the best ask could fill", () => {
    expect(bankStake("agressiva-v1", 50, { entryAsk: 0.5, kellyStake: 0.02, edge: 0.1, askSize: 30 })).toBe(10);
    expect(bankStake("agressiva-v1", 50, { entryAsk: 0.5, kellyStake: 0.02, edge: 0.1, askSize: 10 })).toBeNull();
    expect(bankStake("controlada-v1", 50, { entryAsk: 0.5, kellyStake: 0.02, edge: 0.1, askSize: 1.2 })).toBe(0.6);
    expect(bankStake("agressiva-v1", 50, { entryAsk: 0.5, kellyStake: 0.02, edge: 0.1, askSize: null })).toBe(10);
  });
});

describe("v2 banks (bank manager review 2026-11-09)", () => {
  const now = Date.parse("2026-11-09T12:00:00Z");
  const live = (over: Record<string, unknown> = {}) => ({ entryAsk: 0.5, kellyStake: 0.02, edge: 0.1, askSize: 100,
    source: "live_book", observedAt: "2026-11-09T11:55:00Z", wouldBet: true, ...over });
  const ctx = (over: Record<string, number> = {}) => ({ now, balance: 50, open: 0, dayStaked: 0, ...over });
  it("only v2 banks and controlada-v3 take new bets", () => {
    expect(ACTIVE_BANKS.map((b) => b.id)).toEqual(["agressiva-v2", "controlada-v2", "controlada-v3"]);
  });
  it("need a live book with known size, at most 30 min old", () => {
    expect(bankStake("agressiva-v2", 50, live(), ctx())).toBe(10);
    expect(bankStake("agressiva-v2", 50, live({ source: "pick_quote" }), ctx())).toBeNull();
    expect(bankStake("agressiva-v2", 50, live({ source: "odds_tick", askSize: null }), ctx())).toBeNull();
    expect(bankStake("agressiva-v2", 50, live({ askSize: null }), ctx())).toBeNull();
    expect(bankStake("agressiva-v2", 50, live({ observedAt: "2026-11-09T11:20:00Z" }), ctx())).toBeNull();
    expect(bankStake("agressiva-v2", 50, live(), undefined)).toBeNull();
  });
  it("aggressive: never more than 50% of the balance in play", () => {
    expect(bankStake("agressiva-v2", 40, live(), ctx({ open: 10 }))).toBe(10);   // 20 in play = 40%
    expect(bankStake("agressiva-v2", 30, live(), ctx({ open: 20 }))).toBeNull(); // would be 60%
    expect(bankStake("agressiva-v2", 35, live(), ctx({ open: 15 }))).toBe(10);   // exactly 50%
  });
  it("controlled: only would_bet entries, 6% of the balance per kickoff day", () => {
    expect(bankStake("controlada-v2", 50, live(), ctx())).toBe(1);
    expect(bankStake("controlada-v2", 50, live({ wouldBet: false }), ctx())).toBeNull();   // edge < 3% or flagged
    expect(bankStake("controlada-v2", 50, live(), ctx({ dayStaked: 2.5 }))).toBe(0.5);     // 3.00 - 2.50 left today
    expect(bankStake("controlada-v2", 50, live(), ctx({ dayStaked: 2.8 }))).toBeNull();    // 0.20 < minimum stake
  });
  it("drawdown follows settlement order and reports the current drop", () => {
    const s = bankState("agressiva-v2", [
      { stake: 10, outcome: "lost", pnl: -10, recordedAt: "2026-11-09T01:00:00Z", settledAt: "2026-11-09T05:00:00Z" },
      { stake: 10, outcome: "won", pnl: 10, recordedAt: "2026-11-09T02:00:00Z", settledAt: "2026-11-09T03:00:00Z" },
    ]);
    expect(s.peak).toBe(60);              // won first (03:00), then lost (05:00)
    expect(s.maxDrawdown).toBeCloseTo(10 / 60);
    expect(s.drawdown).toBeCloseTo(10 / 60);
  });
});
