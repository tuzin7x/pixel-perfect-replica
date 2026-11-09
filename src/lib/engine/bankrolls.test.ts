import { describe, expect, it } from "vitest";
import { bankPnl, bankStake, bankState } from "./bankrolls";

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
