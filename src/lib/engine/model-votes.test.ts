/**
 * Re-audit item 20 (2026-11-14): the runner's research shadows (players and the two Contextual/Critical/
 * Final variants) are recorded in shadow_forecasts like any model, but they never vote in the
 * "why this pick" panel (R27): not in the count, not in the list. The other p7 rules stay as they were.
 */
import { describe, expect, it } from "vitest";
import { votesFromRows } from "./model-votes";
import { isResearchShadow, RESEARCH_SHADOW_VERSIONS } from "./research-shadows";

const m = { team1_id: "A", team2_id: "B" };
const row = (model_version: string, team1_prob: number, o: Partial<{ team1_id: string; team2_id: string; created_at: string }> = {}) => ({
  model_version, team1_prob, team1_id: o.team1_id ?? "A", team2_id: o.team2_id ?? "B",
  created_at: o.created_at ?? "2026-11-14T10:00:00Z", scheduled_at: "2026-11-14T15:00:00Z" });

describe("model votes of one fixture", () => {
  it("research shadows never vote; the champion, research models and the current ML do", () => {
    const votes = votesFromRows([
      row("elo-series-v1/k24", 0.6),
      row("contextual-critic-v1/both-l100", 0.7),
      row("contextual-critic-v1/context-l0.3", 0.71),
      row("lgbm-players-v1", 0.65), row("lgbm-players-v1/base", 0.64),
      row("glicko-v1/c12-rd350", 0.58),
      row("lgbm-20261114-7eca68b5", 0.62), row("logreg-20261113-old00000", 0.4),
      row("market-correction-v1/beta0", 0.55),
    ], m, new Set(["lgbm-20261114-7eca68b5"]));
    expect(votes.map((v) => v.version)).toEqual(["elo-series-v1/k24", "glicko-v1/c12-rd350", "lgbm-20261114-7eca68b5"]);
  });
  it("keeps the first row per version, drops rows after kickoff and orients swapped slots", () => {
    const votes = votesFromRows([
      row("v6-tier-fast", 0.3, { team1_id: "B", team2_id: "A" }), row("v6-tier-fast", 0.9),
      row("v5-shadow", 0.7, { created_at: "2026-11-14T16:00:00Z" }),
      row("v7-roster", 0.6, { team1_id: "A", team2_id: "C" }),
    ], m, new Set());
    expect(votes).toHaveLength(1);
    expect(votes[0]).toMatchObject({ version: "v6-tier-fast", p1: 0.7 });
  });
  it("the shared list holds exactly the recorded research names", () => {
    expect([...RESEARCH_SHADOW_VERSIONS].every(isResearchShadow)).toBe(true);
    for (const v of ["elo-series-v1/k24", "lgbm-20261114-7eca68b5", "lgbm-v2-20261109-ab89e37c", "v6-tier-fast", "ensemble-v1/elo-glicko-ctx", "lgbm-players-v10"])
      expect(isResearchShadow(v), v).toBe(false);
  });
});
