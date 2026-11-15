import type { TransparentAssessment } from "@/lib/engine/transparent-assessment";
import { consensusElite } from "@/lib/engine/consensus";
import type { EvidenceGrade, EvidenceLevel } from "@/lib/engine/evidence-level";

export type PickTier = "model" | "consensus" | "moderate" | "lean" | "exploratory" | "preliminary" | "none";

export interface PickDisplay {
  side: "team1" | "team2" | null;
  tier: PickTier;
  /** Short origin label (tooltip/details only, never a probability). */
  label: string;
  /** 0-3 evidence bars from the deterministic rubric. */
  level: EvidenceLevel;
  evidence: EvidenceGrade | null;
  /** Never a certified/settled bet. UI may show a neutral "Tendência" line. */
  researchSide: "team1" | "team2" | null;
  researchLabel: string | null;
  /** Consensus pick where BOTH models give the side >= 70% (display only). */
  elite?: boolean;
  /** The assessment's per-side evidence when it chose no side itself (`evidenceIfChosen`). */
  evidenceIfChosen?: TransparentAssessment["evidenceIfChosen"];
}

/** A visible green "Palpite 7x Bot" is a recommendation, not every
 * research lean. Fail closed for old/cached assessments too, because they may
 * contain the old always-pick fallback. Odds are intentionally absent.
 *
 * Only a recorded, temporal-holdout-validated model with >=58% for its
 * selected side and at least 2/3 verified evidence bars may be highlighted.
 * Everything else is abstention.
 */
export function pickDisplay(assessment: TransparentAssessment | null | undefined): PickDisplay {
  const candidate = assessment?.researchSide;
  const researchSide =
    (candidate === "team1" || candidate === "team2") &&
    assessment?.evidenceGrade && assessment.evidenceGrade.level >= 1 &&
    (assessment.kind === "recorded_model" &&
      assessment.researchBasis === "recorded_elo" &&
      Number.isFinite(assessment.probability1) &&
      Math.max(assessment.probability1, 1 - assessment.probability1) >= .55 ||
      assessment.kind === "exploratory_form" &&
      assessment.researchBasis === "verified_form")
      ? candidate : null;
  const none: PickDisplay = {
    side: null, tier: "none",
    label: "Skippar",
    level: 0, evidence: assessment?.evidenceGrade ?? null,
    evidenceIfChosen: assessment?.evidenceIfChosen ?? null,
    researchSide,
    researchLabel: researchSide
      ? assessment?.researchBasis === "recorded_elo"
        ? "Tendência Elo · não validada"
        : "Tendência de forma · sem %"
      : null,
  };
  const ai = assessment?.botViews.find((b) => b.mode === "ai");
  const grade = assessment?.evidenceGrade;
  const side = ai?.side;
  // Alta confiança: recorded Elo >= 60% and the V6 model agrees >= 65% (cyan).
  if (assessment?.kind === "recorded_model" && ai?.basis === "consensus" && (side === "team1" || side === "team2")) {
    const c = side === "team1" ? assessment.probability1 : assessment.probability2;
    if (Number.isFinite(c) && c >= 0.6 && c < 1)
      return { side, tier: "consensus", label: "Alta confiança", level: grade?.level ?? 1,
        evidence: grade ?? null, researchSide: null, researchLabel: null,
        elite: consensusElite(assessment.probability1, assessment.consensusProbability1) };
  }
  // Moderate tier: recorded model >= 60% with sample, no independent channel (amber).
  if (assessment?.kind === "recorded_model" && ai?.basis === "moderate" && (side === "team1" || side === "team2")) {
    const c = side === "team1" ? assessment.probability1 : assessment.probability2;
    if (Number.isFinite(c) && c >= 0.6 && c < 1)
      return { side, tier: "moderate", label: "Moderado", level: grade?.level ?? 1,
        evidence: grade ?? null, researchSide: null, researchLabel: null };
  }
  if (!assessment || assessment.kind !== "recorded_model" ||
      assessment.validatedModel !== true ||
      !grade || grade.level < 2 || ai?.basis !== "model" ||
      (side !== "team1" && side !== "team2")) return none;
  const chance = side === "team1" ? assessment.probability1 : assessment.probability2;
  if (!Number.isFinite(chance) || chance < 0.58 || chance >= 1) return none;
  return { side, tier: "model", label: "Modelo", level: grade.level,
    evidence: grade, researchSide: null, researchLabel: null };
}

/** Policy p8 (owner, 2026-11-11): what a card highlights is the pick RECORDED in the ledger.
 * Without a recorded pick the display is an abstention (the research lean stays as a lean);
 * with one, the side is the recorded side whatever a later re-analysis says. */
export function ledgerPickDisplay(derived: PickDisplay, recorded: { side: "team1" | "team2"; kind: string } | null): PickDisplay {
  if (!recorded) return { ...derived, side: null, tier: "none", label: "Skippar", elite: false };
  const tier: PickTier = recorded.kind === "consensus" ? "consensus" : recorded.kind === "moderate" ? "moderate"
    : recorded.kind === "lean" ? "lean" : "model";
  if (derived.side === recorded.side && derived.tier === tier) return derived;
  // The recorded side was chosen where the assessment chose none (p11 lean, ML, ensemble): grade the evidence
  // of THAT side with the same rubric, never "Nenhuma equipe escolhida" under a chosen team (2026-11-15).
  const graded = derived.side === null ? derived.evidenceIfChosen?.[recorded.side] ?? null : null;
  return { ...derived, side: recorded.side, tier, label: tier === "consensus" ? "Alta confiança" : tier === "moderate" ? "Palpite moderado"
      : tier === "lean" ? "Inclinação (p11)" : "Palpite registrado",
    ...(graded ? { level: graded.level, evidence: graded } : {}) };
}
