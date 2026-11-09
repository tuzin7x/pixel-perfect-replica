/**
 * Whether a research model's numbers may be shown to members (owner-approved
 * 2026-11-08). A shadow model is displayed only after its prospective record,
 * paired on the same settled fixtures, is better than the registered Elo:
 * at least MIN_PAIRED fixtures AND the paired bootstrap IC95 of the mean log
 * loss difference (model − Elo) entirely below zero (quant review round 2: a
 * lower point estimate is not evidence; same rule as /modelos `lab-board.ts`).
 * map-v2 was shown from day one and went 11/22 (log loss 0,698 vs Elo 0,638),
 * which misled readers.
 *
 * Pairs are oriented by team ids: a reference row with the two teams swapped
 * is flipped (1 − p, outcome negated) instead of dropped; a row whose pairing
 * differs is skipped. Rows without team ids (legacy) are assumed to share the
 * orientation and must agree on the outcome. Pure; the server feeds it
 * settled shadow_forecasts.
 */
import { logLoss, pairedBootstrap, type PairedInterval } from "./paired-bootstrap";

export const RESEARCH_DISPLAY_MIN_PAIRED = 100;

export type PairedRow = { matchId: string; p: number; team1Won: boolean;
  team1Id?: string | null | undefined; team2Id?: string | null | undefined;
  /** UTC kickoff day, for the day-cluster bootstrap. */
  day?: string | null | undefined };
export type DisplayGate = { visible: boolean; n: number; deltaLogLoss: number | null; interval: PairedInterval | null };

/** Reference row re-expressed for the model row's team1; null when the pairing differs. */
function oriented(model: PairedRow, ref: PairedRow): { p: number; team1Won: boolean } | null {
  if (!model.team1Id || !model.team2Id || !ref.team1Id || !ref.team2Id) return { p: ref.p, team1Won: ref.team1Won };
  if (ref.team1Id === model.team1Id && ref.team2Id === model.team2Id) return { p: ref.p, team1Won: ref.team1Won };
  if (ref.team1Id === model.team2Id && ref.team2Id === model.team1Id) return { p: 1 - ref.p, team1Won: !ref.team1Won };
  return null;
}

export function researchDisplayGate(model: PairedRow[], reference: PairedRow[],
  minPaired = RESEARCH_DISPLAY_MIN_PAIRED, opts: { B?: number } = {}): DisplayGate {
  const ref = new Map(reference.map((r) => [r.matchId, r]));
  const diffs: number[] = [];
  const days: string[] = [];
  for (const r of model) {
    const b0 = ref.get(r.matchId);
    if (!b0 || !Number.isFinite(r.p) || !Number.isFinite(b0.p)) continue;
    const b = oriented(r, b0);
    if (!b || b.team1Won !== r.team1Won) continue;
    const y = r.team1Won ? 1 : 0;
    diffs.push(logLoss(r.p, y) - logLoss(b.p, y));
    days.push(String(r.day ?? ""));
  }
  const n = diffs.length;
  const deltaLogLoss = n ? diffs.reduce((a, b) => a + b, 0) / n : null;
  const interval = pairedBootstrap(diffs, { B: opts.B ?? 4000, clusters: days.every(Boolean) ? days : undefined });
  return { visible: n >= minPaired && interval !== null && interval.upper < 0, n, deltaLogLoss, interval };
}
