import type { TransparentAssessment } from "@/lib/engine/transparent-assessment";
import type { EvidenceGrade, EvidenceLevel } from "@/lib/engine/evidence-level";

export type PickTier = "model" | "exploratory" | "preliminary" | "none";

export interface PickDisplay {
  side: "team1" | "team2" | null;
  tier: PickTier;
  /** Short origin label (tooltip/details only, never a probability). */
  label: string;
  /** 0-3 evidence bars from the deterministic rubric. */
  level: EvidenceLevel;
  evidence: EvidenceGrade | null;
}

/** Single mapping from the odds-independent assessment to the card marker.
 * Only a recorded model is called "Modelo"; nothing here shows a percentage.
 * A pick without a computed grade falls back to 1 bar (never higher). */
export function pickDisplay(assessment: TransparentAssessment | null | undefined): PickDisplay {
  const ai = assessment?.botViews.find((b) => b.mode === "ai");
  const side = ai && ai.basis !== "hypothesis" ? ai.side : null;
  if (!assessment || !side) return { side: null, tier: "none", label: "Sem palpite fundamentado", level: 0, evidence: null };
  const grade = assessment.evidenceGrade ?? null;
  const level: EvidenceLevel = grade && grade.level > 0 ? grade.level : 1;
  if (assessment.kind === "recorded_model") return { side, tier: "model", label: "Modelo", level, evidence: grade };
  // Non-model picks can never show 3 bars: high evidence needs a validated model.
  const capped: EvidenceLevel = level >= 3 ? 2 : level;
  if (assessment.kind === "preliminary") return { side, tier: "preliminary", label: "Preliminar", level: 1, evidence: grade };
  return { side, tier: "exploratory", label: "Exploratório", level: capped, evidence: grade };
}
