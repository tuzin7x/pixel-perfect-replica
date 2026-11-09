/**
 * Ensemble pick tier (owner-approved 2026-11-06). When the bot abstains and
 * there is no ML pick, the calibrated ensemble recorded before kickoff becomes
 * the fixture's single pick if it gives one side >= ENSEMBLE_PICK_MIN.
 * Retrospective pick-policy study (docs/research/agreement-gate.md): ensemble
 * >= 65% hit 76,9% on validation and 77,4% on test, covering ~25-32% of series.
 * Never used when the models conflict (the agreement gate removed an Elo pick).
 */
export const ENSEMBLE_PICK_MIN = 0.65;
export type EnsemblePickView = { name: string; side: "team1" | "team2"; percent: number; p1: number };

export function ensemblePickView(p1: number | null | undefined, team1: string, team2: string, conflict = false, sampleOk = true): EnsemblePickView | null {
  if (conflict || !sampleOk || typeof p1 !== "number" || !Number.isFinite(p1) || p1 <= 0 || p1 >= 1) return null;
  const side1 = p1 >= 0.5, p = side1 ? p1 : 1 - p1;
  if (p < ENSEMBLE_PICK_MIN) return null;
  return { name: side1 ? team1 : team2, side: side1 ? "team1" : "team2", percent: Math.round(p * 1000) / 10, p1 };
}
