import { describe, expect, it } from "vitest";
import { accuracy, brierScore, calibrationBins, impliedFromDecimalOdds, logLoss } from "./metrics";

describe("metrics", () => {
  const items = [
    { p: 0.8, outcome: 1 as const },
    { p: 0.3, outcome: 1 as const },
    { p: 0.6, outcome: 0 as const },
  ];

  it("Brier score is the mean squared error", () => {
    // (0.04 + 0.49 + 0.36) / 3
    expect(brierScore(items)).toBeCloseTo(0.89 / 3, 12);
  });

  it("Log loss matches the definition", () => {
    const expected = -(Math.log(0.8) + Math.log(0.3) + Math.log(0.4)) / 3;
    expect(logLoss(items)).toBeCloseTo(expected, 12);
  });

  it("Log loss stays finite for certain wrong predictions", () => {
    expect(Number.isFinite(logLoss([{ p: 1, outcome: 0 }]))).toBe(true);
  });

  it("accuracy counts the >50% side and ignores 50/50", () => {
    expect(accuracy([...items, { p: 0.5, outcome: 1 }])).toBeCloseTo(1 / 3, 12);
  });

  it("empty sets return NaN instead of a fake score", () => {
    expect(Number.isNaN(brierScore([]))).toBe(true);
    expect(Number.isNaN(accuracy([]))).toBe(true);
  });

  it("calibration bins cover every prediction once", () => {
    const bins = calibrationBins([...items, { p: 1, outcome: 1 }], 10);
    expect(bins.reduce((s, b) => s + b.count, 0)).toBe(4);
  });

  it("implied odds remove the bookmaker margin", () => {
    const r = impliedFromDecimalOdds(1.5, 2.5);
    expect(r.a + r.b).toBeCloseTo(1, 12);
    expect(r.a).toBeCloseTo((1 / 1.5) / (1 / 1.5 + 1 / 2.5), 12);
    expect(r.overround).toBeCloseTo(1 / 1.5 + 1 / 2.5 - 1, 12);
  });
});
