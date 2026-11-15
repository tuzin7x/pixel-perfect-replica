import { describe, expect, it } from "vitest";
import { abstentionWaits, missingModelInputs } from "./pregame-opinions.server";

const kick = Date.parse("2026-11-13T18:00:00Z");
const at = (h: number) => kick - h * 3600_000;

describe("policy p10: model unavailable vs model decided", () => {
  it("lists the missing inputs (p12, owner 2026-11-15: one model, so only the Elo can be missing)", () => {
    expect(missingModelInputs({ mlForecast: null, ensembleP1: null, assessment: { kind: "preliminary" } })).toEqual(["elo"]);
    expect(missingModelInputs({ mlForecast: null, ensembleP1: null, assessment: { kind: "recorded_model" } })).toEqual([]);
    expect(missingModelInputs({ mlForecast: { p1: 0.5 }, ensembleP1: 0.52, assessment: { kind: "recorded_model" } })).toEqual([]);
  });
  it("repro 13/11: window opens at T-3h, ML arrives at T-37min -> the abstention waits instead of freezing", () => {
    expect(abstentionWaits(null, ["ml"], "2026-11-13T18:00:00Z", at(1.9))).toBe(true);
    expect(abstentionWaits(null, ["ml"], "2026-11-13T18:00:00Z", at(1))).toBe(false); // T-1h: recorded, marked unavailable
  });
  it("an abstention with every input present is recorded at once; a pick never waits here", () => {
    expect(abstentionWaits(null, [], "2026-11-13T18:00:00Z", at(2.9))).toBe(false);
    expect(abstentionWaits("teamA", ["ml"], "2026-11-13T18:00:00Z", at(2.9))).toBe(false);
  });
});
