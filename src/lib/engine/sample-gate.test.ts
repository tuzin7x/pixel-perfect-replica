import { describe, expect, it } from "vitest";
import { fallbackPickSampleOk } from "./sample-gate";
import { ensemblePickView } from "./ensemble-pick";
import { mlPickView } from "./ml-pick";

const f = (played: number, recent: number) => ({ played, last90Days: { played: recent } });

describe("fallback pick sample gate", () => {
  it("needs >= 5 series and >= 2 in 90 days for both teams", () => {
    expect(fallbackPickSampleOk(f(5, 2), f(9, 4))).toBe(true);
    expect(fallbackPickSampleOk(f(4, 4), f(9, 4))).toBe(false);
    expect(fallbackPickSampleOk(f(9, 1), f(9, 4))).toBe(false);
    expect(fallbackPickSampleOk(null, f(9, 4))).toBe(false);
  });
  it("turns ML and ensemble picks into abstentions when the sample is thin", () => {
    const ml = { version: "lgbm-x", p1: 0.74, recordedAt: "2026-11-09T00:00:00Z" };
    expect(mlPickView(ml, "A", "B")?.name).toBe("A");
    expect(mlPickView(ml, "A", "B", false)).toMatchObject({ name: null, percent: 74 });
    expect(ensemblePickView(0.7, "A", "B")?.name).toBe("A");
    expect(ensemblePickView(0.7, "A", "B", false, false)).toBeNull();
  });
});
