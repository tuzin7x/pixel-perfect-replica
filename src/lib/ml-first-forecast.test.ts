import { describe, expect, it } from "vitest";
import { firstFamilyForecast } from "./pregame-insights.server";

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
});
