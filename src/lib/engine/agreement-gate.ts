/**
 * Agreement gate (pure). An Elo-based pick (validated, moderate or "Alta
 * confiança") is kept only when the calibrated ensemble recorded before
 * kickoff gives the same side at least AGREEMENT_MIN. Pick-policy study
 * (docs/research/agreement-gate.md, 9.908 series, chosen on validation, test
 * read once): Elo >= 58% alone hit 69,2% on test; with the ensemble agreeing
 * >= 55%, 74,3% (validation 65,2% -> 70,8%), with ~20% fewer picks.
 * It only removes picks (more abstention); it never creates or flips one.
 */
export const AGREEMENT_MIN = 0.55;
export const AGREEMENT_GATED_BASES = new Set(["model", "moderate", "consensus"]);
export type GateDecision = { keep: boolean; ensembleSide: number | null; reason: string | null };

export function agreementGate(side: "team1" | "team2" | null | undefined, basis: string | null | undefined, ensembleP1: number | null | undefined): GateDecision {
  if (!side || !basis || !AGREEMENT_GATED_BASES.has(basis)) return { keep: true, ensembleSide: null, reason: null };
  if (typeof ensembleP1 !== "number" || !Number.isFinite(ensembleP1) || ensembleP1 <= 0 || ensembleP1 >= 1)
    return { keep: true, ensembleSide: null, reason: null };
  const p = side === "team1" ? ensembleP1 : 1 - ensembleP1;
  if (p >= AGREEMENT_MIN) return { keep: true, ensembleSide: p, reason: null };
  return { keep: false, ensembleSide: p,
    reason: `Filtro de concordância: o ensemble calibrado dá só ${(p * 100).toFixed(1).replace(".", ",")}% para este lado (mínimo ${AGREEMENT_MIN * 100}%). Sem palpite.` };
}
