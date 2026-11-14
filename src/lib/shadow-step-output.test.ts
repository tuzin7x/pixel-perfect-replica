/**
 * Review of audit Z0 (2026-11-14): a guard refusal counted by `insertDrafts` reaches the job log as an
 * issue (job "partial"), never a plain "0" that reads like "nothing to record" (R22).
 */
import { describe, expect, it } from "vitest";
import { runResearchStep } from "./scheduled-research.server";
import { shadowStepOutput } from "./shadow-forecasts.server";

describe("shadowStepOutput", () => {
  it("no refusal: just the count, no issue", () => {
    expect(shadowStepOutput({ recorded: 3 })).toEqual({ text: "3", issues: [] });
  });
  it("refusals by reason become issues and are shown next to the count", () => {
    const out = shadowStepOutput({ recorded: 5, refused: 3, refusedByReason: { shadow_match_not_upcoming: 2, shadow_kickoff_mismatch: 1 } });
    expect(out.text).toBe("5 recusas: shadow_kickoff_mismatch=1, shadow_match_not_upcoming=2");
    expect(out.issues).toEqual([
      "recusa do gatilho guard_shadow_forecast shadow_kickoff_mismatch x1",
      "recusa do gatilho guard_shadow_forecast shadow_match_not_upcoming x2",
    ]);
  });
  it("a research step with a refusal lands in the job issues (job partial), not only in the step text", async () => {
    const steps: Record<string, string> = {}, issues: string[] = [];
    await runResearchStep(steps, issues, "shadow_v6",
      async () => shadowStepOutput({ recorded: 0, refused: 2, refusedByReason: { shadow_match_not_upcoming: 2 } }), Date.now() + 60_000);
    expect(steps["shadow_v6"]).toBe("0 recusas: shadow_match_not_upcoming=2");
    expect(issues).toEqual(["shadow_v6: recusa do gatilho guard_shadow_forecast shadow_match_not_upcoming x2"]);
  });
});
