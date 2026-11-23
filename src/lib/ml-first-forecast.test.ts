import { describe, expect, it } from "vitest";
import { firstFamilyForecast, orientToFixture } from "@/lib/opinions/pregame-insights.server";

describe("ML pick reads the family's first forecast", () => {
  it("keeps the earliest pre-kickoff forecast, not a later version crossing 60%", () => {
    const r = firstFamilyForecast([
      { match_id: "m", model_version: "lgbm-b", team1_prob: 0.64, created_at: "2026-11-09T10:00:00Z" },
      { match_id: "m", model_version: "lgbm-a", team1_prob: 0.55, created_at: "2026-11-08T20:00:00Z" },
      { match_id: "n", model_version: "lgbm-b", team1_prob: 0.7, created_at: "2026-11-09T10:00:00Z" },
    ]);
    expect(r.get("m")).toEqual({ version: "lgbm-a", p1: 0.55, recordedAt: "2026-11-08T20:00:00Z" });
    expect(r.get("n")?.p1).toBe(0.7);
  });
  it("orients forecasts to the fixture's current team1 and drops mismatched teams", () => {
    const fx = new Map([["m", { team1_id: "a", team2_id: "b" }]]);
    const r = orientToFixture([
      { match_id: "m", team1_id: "a", team2_id: "b", team1_prob: 0.7 },
      { match_id: "m", team1_id: "b", team2_id: "a", team1_prob: 0.7 },   // swapped
      { match_id: "m", team1_id: "a", team2_id: "x", team1_prob: 0.7 },   // other pairing
      { match_id: "z", team1_id: "a", team2_id: "b", team1_prob: 0.7 },   // unknown fixture
    ], fx);
    expect(r.map((x) => Number(x.team1_prob))).toEqual([0.7, 0.30000000000000004]);
  });
});
