import { describe, expect, it } from "vitest";
import { divergence, mapWinProb, marketChance, roundRateFromSeries, scoreWinProb, seriesFromMaps } from "./live-win-prob";

describe("chance pelo placar", () => {
  it("is symmetric and 50% for an even map and an even series", () => {
    expect(mapWinProb(0, 0, 0.5)).toBeCloseTo(0.5, 6);
    expect(mapWinProb(12, 12, 0.5)).toBeCloseTo(0.5, 6);
    expect(seriesFromMaps(0, 0, 3, 0.5)).toBeCloseTo(0.5, 6);
    expect(scoreWinProb({ maps: { t1: 0, t2: 0 }, rounds: null, bestOf: 3 }, null)).toBeCloseTo(0.5, 6);
  });
  it("a big lead on the map moves the series a lot; won/lost states are 1/0", () => {
    const lead = scoreWinProb({ maps: { t1: 1, t2: 0 }, rounds: { t1: 10, t2: 3 }, bestOf: 3 }, 0.5);
    expect(lead).toBeGreaterThan(0.9);
    expect(mapWinProb(12, 3, 0.5)).toBeGreaterThan(0.99);
    expect(mapWinProb(16, 14, 0.5)).toBe(1);
    expect(scoreWinProb({ maps: { t1: 2, t2: 1 }, rounds: null, bestOf: 3 }, 0.5)).toBe(1);
  });
  it("overtime blocks: 15-15 starts a fresh block, 15-14 favours the leader", () => {
    expect(mapWinProb(15, 15, 0.5)).toBeCloseTo(0.5, 6);
    expect(mapWinProb(15, 14, 0.5)).toBeGreaterThan(0.5);
  });
  it("starts from the pre-match price: a 70% favourite stays favourite at 0-0", () => {
    const p = roundRateFromSeries(0.7, 3);
    expect(p).toBeGreaterThan(0.5);
    expect(scoreWinProb({ maps: { t1: 0, t2: 0 }, rounds: null, bestOf: 3 }, 0.7)).toBeCloseTo(0.7, 2);
    expect(scoreWinProb({ maps: { t1: 0, t2: 1 }, rounds: { t1: 2, t2: 10 }, bestOf: 3 }, 0.7)).toBeLessThan(0.3);
  });
  it("compares with the market without the margin", () => {
    expect(marketChance(0.55, 0.5)).toBeCloseTo(0.5238, 3);
    expect(marketChance(null, 0.5)).toBeNull();
    expect(divergence(0.85, 0.6)).toEqual({ level: "forte", points: -25 });
    expect(divergence(0.5, 0.55)).toEqual({ level: "alinhado", points: 5 });
  });
});
