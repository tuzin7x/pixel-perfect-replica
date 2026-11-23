import { describe, expect, it } from "vitest";
import { validateMonitor, wilson } from "./monitor-validation";

describe("validateMonitor", () => {
  it("uses each match's highest check and compares its focus with the official winner", () => {
    const snaps = [
      { match_id: "m1", as_of: "1", score: 10, verdict: "baixa", focus: "B" },
      { match_id: "m1", as_of: "2", score: 50, verdict: "alta", focus: "A" },
      { match_id: "m2", as_of: "1", score: 30, verdict: "moderada", focus: "B" },
      { match_id: "m3", as_of: "1", score: 60, verdict: "alta", focus: "B" },
      { match_id: "m4", as_of: "1", score: 5, verdict: "baixa", focus: null },
    ];
    const out = validateMonitor(snaps, [{ id: "m1", winnerSide: "A" }, { id: "m2", winnerSide: "A" }, { id: "m3", winnerSide: "A" }, { id: "m4", winnerSide: "B" }]);
    const high = out.find((b) => b.band === "alta ou mais")!;
    expect(high).toMatchObject({ matches: 2, withFocus: 2, focusWon: 1, rate: 0.5 });
    expect(out.find((b) => b.band === "baixa")).toMatchObject({ matches: 1, withFocus: 0, rate: null });
  });
  it("Wilson interval", () => {
    const [lo, hi] = wilson(5, 10)!;
    expect(lo).toBeCloseTo(0.237, 2);
    expect(hi).toBeCloseTo(0.763, 2);
    expect(wilson(0, 0)).toBeNull();
  });
});
