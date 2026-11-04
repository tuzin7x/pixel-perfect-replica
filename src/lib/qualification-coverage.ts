import type { PregameInsight } from "./engine/pregame";
import { pickDisplay } from "./pick-display";

/** Explain qualification coverage without converting exploratory opinions to picks.
 * Input must be the same pre-kickoff assessment used by the public UI.
 */
export type QualificationReason =
  | "qualified" | "missing_analysis" | "missing_recorded_model"
  | "model_not_validated" | "insufficient_evidence"
  | "low_probability" | "no_model_selection";

export function qualificationReason(insight: PregameInsight | null | undefined): QualificationReason {
  if (!insight?.assessment) return "missing_analysis";
  const a = insight.assessment;
  if (pickDisplay(a).side) return "qualified";
  if (a.kind !== "recorded_model") return "missing_recorded_model";
  if (a.validatedModel !== true) return "model_not_validated";
  if (!a.evidenceGrade || a.evidenceGrade.level < 2) return "insufficient_evidence";
  const p = a.probability1;
  if (!Number.isFinite(p) || p <= 0 || p >= 1 || Math.max(p, 1 - p) < .58)
    return "low_probability";
  return "no_model_selection";
}

export function qualificationCoverage(insights: readonly (PregameInsight | null | undefined)[]) {
  const counts: Record<QualificationReason, number> = {
    qualified: 0, missing_analysis: 0, missing_recorded_model: 0,
    model_not_validated: 0, insufficient_evidence: 0,
    low_probability: 0, no_model_selection: 0,
  };
  for (const insight of insights) counts[qualificationReason(insight)]++;
  return {
    total: insights.length,
    qualified: counts.qualified,
    skipped: insights.length - counts.qualified,
    coverage: insights.length ? counts.qualified / insights.length : 0,
    reasons: counts,
  };
}
