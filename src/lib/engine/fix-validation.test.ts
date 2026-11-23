import { describe, expect, it } from "vitest";
import { validateFix } from "./fix-validation";

describe("fix validation", () => {
  it("per peak level: money side wins, underdog wins vs its opening price", () => {
    const r = validateFix([
      { matchId: "a", score: 70, level: "alta", side: "B", openA: 0.7 },
      { matchId: "b", score: 65, level: "alta", side: "A", openA: 0.6 },
      { matchId: "c", score: 5, level: "normal", side: null, openA: 0.3 },
      { matchId: "d", score: 80, level: "alta", side: "A", openA: null },
    ], [{ matchId: "a", winner: "B" }, { matchId: "b", winner: "B" }, { matchId: "c", winner: "B" }, { matchId: "d", winner: null }]);
    const alta = r.rows.find((x) => x.level === "alta")!;
    expect(r.total).toBe(3);
    expect(alta).toMatchObject({ matches: 2, moneySideWon: 0.5, underdogWon: 1 });
    expect(alta.underdogExpected).toBeCloseTo(0.35);
    expect(r.rows.find((x) => x.level === "normal")).toMatchObject({ matches: 1, underdogWon: 0 });
  });
});
