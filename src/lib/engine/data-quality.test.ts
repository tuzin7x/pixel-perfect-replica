import { describe, expect, it } from "vitest";
import { dataQualityIssues, duplicateFixtures, inconsistentScores } from "./data-quality";

const m = (id: string, over: Record<string, unknown> = {}) => ({ id, status: "upcoming", scheduled_at: "2026-11-06T10:00:00Z", format: "BO3",
  team1_id: "a", team2_id: "b", team1_score: null, team2_score: null, ...over });
describe("data quality", () => {
  it("finds the same pair scheduled twice within 3h", () => {
    expect(duplicateFixtures([m("1"), m("2", { scheduled_at: "2026-11-06T11:00:00Z", team1_id: "b", team2_id: "a" })])[0]!.ids).toEqual(["1", "2"]);
    expect(duplicateFixtures([m("1"), m("2", { scheduled_at: "2026-11-07T11:00:00Z" })])).toEqual([]);
  });
  it("flags finished scores that do not fit the format", () => {
    expect(inconsistentScores([m("1", { status: "finished", team1_score: 2, team2_score: 1 })])).toEqual([]);
    expect(inconsistentScores([m("1", { status: "finished", team1_score: 1, team2_score: 1 })])).toHaveLength(1);
  });
  it("reports stale sources first", () => {
    const now = Date.parse("2026-11-06T12:00:00Z");
    const out = dataQualityIssues({ matches: [m("1", { status: "finished", team1_score: 1, team2_score: 0 })], aliases: [], now,
      sources: [{ name: "Feed", last: "2026-11-06T08:00:00Z", maxHours: 1 }] });
    expect(out[0]!.rule).toBe("fonte_parada");
  });
});
