import type { TransparentAssessment } from "@/lib/engine/transparent-assessment";

export type PickTier = "model" | "exploratory" | "preliminary" | "none";

export interface PickDisplay {
  side: "team1" | "team2" | null;
  tier: PickTier;
  /** Short marker on the closed card. */
  label: string;
}

/** Single mapping from the odds-independent assessment to the card marker.
 * Only a recorded model is called "Modelo"; nothing here shows a percentage. */
export function pickDisplay(assessment: TransparentAssessment | null | undefined): PickDisplay {
  const ai = assessment?.botViews.find((b) => b.mode === "ai");
  const side = ai && ai.basis !== "hypothesis" ? ai.side : null;
  if (!assessment || !side) return { side: null, tier: "none", label: "Sem palpite fundamentado" };
  if (assessment.kind === "recorded_model") return { side, tier: "model", label: "Modelo" };
  if (assessment.kind === "preliminary") return { side, tier: "preliminary", label: "Preliminar · baixa evidência" };
  return { side, tier: "exploratory", label: "Exploratório · baixa evidência" };
}
