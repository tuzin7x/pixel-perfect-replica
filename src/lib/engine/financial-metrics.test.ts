import { describe, expect, it } from "vitest";
import { FIN_GRID_LEVEL, bootMeanCiLevel, finCohortMetrics, type FinEntryRow } from "./financial-metrics";

const at = (i: number) => new Date(Date.parse("2026-11-15T00:00:00Z") + i * 3600_000).toISOString();
const rows = (n: number, winEvery: (i: number) => boolean, ask = 0.5, close: number | null = 0.55): FinEntryRow[] =>
  Array.from({ length: n }, (_, i) => ({ recordedAt: at(i), outcome: winEvery(i) ? "won" : "lost", ask, closeFair: close }));

describe("financial cohort metrics (net of the fee, fixed 1-unit stake)", () => {
  it("money is net of the Polymarket taker fee: a win at 0,50 pays 1/0,5125 - 1", () => {
    const m = finCohortMetrics([{ recordedAt: at(0), outcome: "won", ask: 0.5, closeFair: 0.55 }, { recordedAt: at(1), outcome: "lost", ask: 0.5, closeFair: 0.5 }], { minN: 1 });
    expect(m.units).toBeCloseTo(1 / 0.5125 - 1 - 1, 3);
    expect(m.meanFeeShare).toBeCloseTo(0.0125 / 0.5, 6);
    expect(m.clvMean).toBeCloseTo((0.55 / 0.5125 - 1 + 0.5 / 0.5125 - 1) / 2, 6);
    expect(m.meanOdd).toBeCloseTo(2, 6);
  });

  it("a small sample never concludes, however good it looks", () => {
    const m = finCohortMetrics(rows(20, () => true));
    expect(m.won).toBe(20);
    expect(m.verdict).toBe("amostra_insuficiente");
  });

  it("drawdown and losing streak follow the recording order, not the input order", () => {
    const seq = ["won", "lost", "lost", "lost", "won", "lost"];
    const input = seq.map((o, i) => ({ recordedAt: at(i), outcome: o, ask: 0.5, closeFair: null })).reverse();
    const m = finCohortMetrics(input, { minN: 1 });
    expect(m.longestLosingStreak).toBe(3);
    expect(m.maxDrawdown).toBeCloseTo(4 - (1 / 0.5125 - 1), 3);                  // peak after the first win, trough after the last loss
    expect(m.clvN).toBe(0);
    expect(m.verdict).toBe("amostra_insuficiente");                              // no close = no CLV evidence
  });

  it("verdicts with enough entries: positive needs ROI AND net CLV lower bounds above zero; negative = ROI upper bound below zero", () => {
    expect(finCohortMetrics(rows(200, (i) => i % 5 < 3)).verdict).toBe("positivo");              // 60% at 0,50, close 0,55
    expect(finCohortMetrics(rows(200, (i) => i % 5 < 2, 0.5, 0.45)).verdict).toBe("negativo");  // 40%
    expect(finCohortMetrics(rows(200, (i) => i % 2 === 0, 0.5, 0.5)).verdict).toBe("inconclusivo");
  });

  it("voids and pending entries are counted but never priced; coverage = entries / picks", () => {
    const m = finCohortMetrics([...rows(3, () => true), { recordedAt: at(9), outcome: "void", ask: 0.5, closeFair: null },
      { recordedAt: at(10), outcome: "pending", ask: 0.5, closeFair: null }], { minN: 1, picks: 10 });
    expect([m.entries, m.settled, m.voids, m.pending]).toEqual([5, 3, 1, 1]);
    expect(m.coverage).toBeCloseTo(0.5, 6);
    expect(m.winLo).not.toBeNull();
  });

  it("the grid's Bonferroni level gives a wider interval than 95%", () => {
    const xs = Array.from({ length: 120 }, (_, i) => (i % 3 === 0 ? 1 : -0.4));
    const a = bootMeanCiLevel(xs, 0.95)!, b = bootMeanCiLevel(xs, FIN_GRID_LEVEL)!;
    expect(b.lo).toBeLessThanOrEqual(a.lo);
    expect(b.hi).toBeGreaterThanOrEqual(a.hi);
    expect(bootMeanCiLevel([1], 0.95)).toBeNull();
  });
});
