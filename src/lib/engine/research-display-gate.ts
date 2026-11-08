/**
 * Whether a research model's numbers may be shown to members (owner-approved
 * 2026-11-08). A shadow model is displayed only after its prospective record,
 * paired on the same settled fixtures, is better than the registered Elo:
 * at least MIN_PAIRED fixtures and a lower mean log loss. map-v2 was shown
 * from day one and went 11/22 (log loss 0,698 vs Elo 0,638), which misled
 * readers. Pure; the server feeds it settled shadow_forecasts.
 */
export const RESEARCH_DISPLAY_MIN_PAIRED = 100;

export type PairedRow = { matchId: string; p: number; team1Won: boolean };
export type DisplayGate = { visible: boolean; n: number; deltaLogLoss: number | null };

const ll = (p: number, y: boolean) => {
  const q = Math.min(0.99, Math.max(0.01, p));
  return -(y ? Math.log(q) : Math.log(1 - q));
};

export function researchDisplayGate(model: PairedRow[], reference: PairedRow[],
  minPaired = RESEARCH_DISPLAY_MIN_PAIRED): DisplayGate {
  const ref = new Map(reference.map((r) => [r.matchId, r]));
  let n = 0, sum = 0;
  for (const r of model) {
    const b = ref.get(r.matchId);
    if (!b || b.team1Won !== r.team1Won || !Number.isFinite(r.p) || !Number.isFinite(b.p)) continue;
    n++;
    sum += ll(r.p, r.team1Won) - ll(b.p, b.team1Won);
  }
  const deltaLogLoss = n ? sum / n : null;
  return { visible: n >= minPaired && deltaLogLoss !== null && deltaLogLoss < 0, n, deltaLogLoss };
}
