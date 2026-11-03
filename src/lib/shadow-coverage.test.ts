import { describe, expect, it } from "vitest";
import { summarizeShadowCoverage, type ShadowCoverageFixture } from "./shadow-coverage";
const NOW = Date.UTC(2026, 10, 3, 12);
const H = 3_600_000;
const ELO = "elo-series-v1/k24", V5 = "v5-shadow/hl30";
const fixture = (id: string, minFromNow: number, extra: Partial<ShadowCoverageFixture> = {}): ShadowCoverageFixture => ({
  id, status: "upcoming", scheduled_at: new Date(NOW + minFromNow * 60_000).toISOString(),
  team1_id: "a", team2_id: "b", format: "BO3", ...extra,
});

describe("upcoming V5 vs Elo coverage", () => {
  it("counts unique games, complete pairs, partial and missing with urgent missing", () => {
    const fs = [fixture("paired", 120), fixture("partial", 20), fixture("missing", 14),
      fixture("invalid", 30, { team2_id: "a" }), fixture("started", -10),
      fixture("tooSoon", 1), fixture("tooLate", 24 * 60 + 2),
      fixture("live", 40, { status: "live" }), fixture("wrongFormat", 50, { format: null })];
    const rows = [
      { match_id: "paired", model_version: ELO },
      { match_id: "paired", model_version: V5 },
      { match_id: "paired", model_version: V5 }, // duplicate records cannot inflate coverage
      { match_id: "partial", model_version: ELO },
      { match_id: "missing", model_version: "obsolete-model" },
      { match_id: "not-a-fixture", model_version: V5 },
    ];
    expect(summarizeShadowCoverage(fs, rows, NOW, ELO, V5)).toEqual({
      eligible: 3, paired: 1, partial: 1, missing: 1, missingWithin30Min: 2, truncated: false,
    });
  });
  it("empty schedule does not imply 100% prediction rate", () => {
    expect(summarizeShadowCoverage([], [], NOW, ELO, V5)).toMatchObject({
      eligible: 0, paired: 0, missing: 0, missingWithin30Min: 0,
    });
  });
  it("reports truncated windows so an incomplete query never looks exhaustive", () => {
    expect(summarizeShadowCoverage([fixture("f1", 150)], [
      { match_id: "f1", model_version: ELO }, { match_id: "f1", model_version: V5 },
    ], NOW, ELO, V5, true)).toMatchObject({
      eligible: 1, paired: 1, truncated: true,
    });
  });
  it("ignores old model versions and does not mistake two versions on different fixtures as a pair", () => {
    expect(summarizeShadowCoverage([fixture("f1", 11), fixture("f2", 150)], [
      { match_id: "f1", model_version: ELO },
      { match_id: "f1", model_version: "v5-old" },
      { match_id: "f2", model_version: V5 },
    ], NOW, ELO, V5)).toMatchObject({
      eligible: 2, paired: 0, partial: 2, missing: 0, missingWithin30Min: 1,
    });
  });
});
