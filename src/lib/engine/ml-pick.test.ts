import { describe, it, expect } from "vitest";
import { mlPickView, mlLedgerStats, mlEvolution } from "./ml-pick";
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

describe("mlEvolution", () => {
  it("is cumulative per day over picks only", () => {
    const e = mlEvolution([{ team1_prob: 0.8, team1_won: true, settled_at: "2026-11-06T10:00:00Z" }, { team1_prob: 0.7, team1_won: false, settled_at: "2026-11-06T12:00:00Z" },
      { team1_prob: 0.52, team1_won: true, settled_at: "2026-11-07T10:00:00Z" }, { team1_prob: 0.3, team1_won: false, settled_at: "2026-11-07T11:00:00Z" }]);
    expect(e).toEqual([{ day: "2026-11-06", picks: 2, winrate: 0.5 }, { day: "2026-11-07", picks: 3, winrate: 0.667 }]);
  });
});
