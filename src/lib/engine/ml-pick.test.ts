import { describe, it, expect } from "vitest";
import { mlPickView, mlLedgerStats } from "./ml-pick";
describe("mlPickView", () => {
  it("picks the favoured side only at >= 60%", () => {
    expect(mlPickView({ version: "v", p1: 0.27, recordedAt: "" }, "A", "B")).toMatchObject({ name: "B", percent: 73, strong: true });
    expect(mlPickView({ version: "v", p1: 0.62, recordedAt: "" }, "A", "B")).toMatchObject({ name: "A", strong: false });
    expect(mlPickView({ version: "v", p1: 0.55, recordedAt: "" }, "A", "B")).toMatchObject({ name: null, percent: 55 });
    expect(mlPickView(null, "A", "B")).toBeNull();
  });
});
describe("mlLedgerStats", () => {
  it("counts only picks and splits bands", () => {
    const s = mlLedgerStats([{ team1_prob: 0.8, team1_won: true }, { team1_prob: 0.3, team1_won: true }, { team1_prob: 0.52, team1_won: false }, { team1_prob: 0.62, team1_won: true }]);
    expect(s).toMatchObject({ forecasts: 4, picks: 3, won: 2, lost: 1 });
    expect(s.bands.map(b => b.n)).toEqual([1, 0, 2]);
  });
});
