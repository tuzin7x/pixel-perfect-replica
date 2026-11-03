import { describe, expect, it } from "vitest";
import { isCompleteSeriesScore, projectSeries } from "./series";

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe("format-consistent official series scores", () => {
  it.each(["BO1", "BO3", "BO5"])("accepts exactly the possible finals for %s", (format) => {
    const target = format === "BO1" ? 1 : format === "BO3" ? 2 : 3;
    for (let a = 0; a <= 4; a++) {
      for (let b = 0; b <= 4; b++) {
        expect(isCompleteSeriesScore({format,team1_score:a,team2_score:b}))
          .toBe((a === target && b < target) || (b === target && a < target));
      }
    }
  });
  it("rejects absent, negative, non-integer and non-finite scores", () => {
    for (const value of [null, undefined, -1, 1.5, NaN, Infinity]) {
      expect(isCompleteSeriesScore({format:"BO3",team1_score:2,team2_score:value})).toBe(false);
      expect(isCompleteSeriesScore({format:"BO3",team1_score:value,team2_score:0})).toBe(false);
    }
  });
  it("preserves decisive legacy results without inferring an unknown format", () => {
    expect(isCompleteSeriesScore({team1_score:2,team2_score:1})).toBe(true);
    expect(isCompleteSeriesScore({format:null,team1_score:0,team2_score:-1})).toBe(false);
    expect(isCompleteSeriesScore({format:"BO7",team1_score:4,team2_score:1})).toBe(false);
    expect(isCompleteSeriesScore({format:"",team1_score:2,team2_score:1})).toBe(false);
  });
});

describe("projectSeries", () => {
  it("BO1 keeps the single map probability", () => {
    const r = projectSeries("BO1", [0.63]);
    expect(r.probA).toBeCloseTo(0.63, 10);
    expect(r.outcomes.map((o) => o.score)).toEqual(["1-0", "0-1"]);
  });

  it("BO3 with 60% per map gives 64.8% series win", () => {
    const r = projectSeries("BO3", [0.6, 0.6, 0.6]);
    expect(r.probA).toBeCloseTo(0.648, 10);
    const byScore = Object.fromEntries(r.outcomes.map((o) => [o.score, o.probability]));
    expect(byScore["2-0"]).toBeCloseTo(0.36, 10);
    expect(byScore["2-1"]).toBeCloseTo(0.288, 10);
    expect(byScore["0-2"]).toBeCloseTo(0.16, 10);
    expect(byScore["1-2"]).toBeCloseTo(0.192, 10);
  });

  it("BO3 mutually exclusive scores sum to 100%", () => {
    const r = projectSeries("BO3", [0.7, 0.35, 0.52]);
    expect(sum(r.outcomes.map((o) => o.probability))).toBeCloseTo(1, 12);
    expect(r.outcomes).toHaveLength(4);
  });

  it("BO5 lists six possible scores that sum to 100%", () => {
    const r = projectSeries("BO5", [0.55, 0.4, 0.6, 0.5, 0.45]);
    expect(r.outcomes.map((o) => o.score)).toEqual(["3-0", "3-1", "3-2", "0-3", "1-3", "2-3"]);
    expect(sum(r.outcomes.map((o) => o.probability))).toBeCloseTo(1, 12);
  });

  it("an even matchup stays at 50%", () => {
    expect(projectSeries("BO5", [0.5, 0.5, 0.5, 0.5, 0.5]).probA).toBeCloseTo(0.5, 12);
  });

  it("rejects missing or invalid map probabilities", () => {
    expect(() => projectSeries("BO3", [0.5, 0.5])).toThrow();
    expect(() => projectSeries("BO1", [1.2])).toThrow();
  });
});
