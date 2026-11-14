/**
 * Series-lab shadow challengers (research, pure): Glicko (rating uncertainty)
 * and a calibrated ensemble (production-style Elo K24 + Glicko + as-of
 * context: rest, 48h load, event tier, format). Retrospective study:
 * docs/research/series-lab.md (test log loss 0,6291 Glicko and 0,6288
 * ensemble vs 0,6506 Elo, IC95 entirely below zero). A finished series is
 * used only once its result is available (BO1 2h / BO3 5h / BO5 8h after the
 * kickoff, and before the cutoff). The ensemble is fitted on walk-forward rows
 * of the same history (features computed before each series). Odds never enter.
 */
import { Glicko, GLICKO_PARAMS, GLICKO_VERSION } from "./glicko";
import { fitLogistic, predictLogistic, logit, contextFeatures, CONTEXT_NAMES, ENSEMBLE_VERSION, ENSEMBLE_V2_VERSION, ENSEMBLE_V2_NAMES, v2Row, fitSymmetric } from "./ensemble";

export const SHADOW_GLICKO = `${GLICKO_VERSION}/c12-rd350`;
export const SHADOW_ENSEMBLE = `${ENSEMBLE_VERSION}/elo-glicko-ctx`;
export const ENSEMBLE_FEATURES = ["elo", "glicko", ...CONTEXT_NAMES];
/** Audit A3: symmetric ensemble, recorded in parallel as a new shadow (v1 is never changed in place). */
export const SHADOW_ENSEMBLE_V2 = `${ENSEMBLE_V2_VERSION}/sym-elo-glicko-ctx`;

export type LabMatch = {
  id: string; scheduled_at: string; format: string | null; team1_id: string | null; team2_id: string | null;
  team1_score: number | null; team2_score: number | null; tournament?: { tier?: string | null } | null;
};
export type LabTarget = { id: string; scheduled_at: string; format: string | null; team1_id: string; team2_id: string; tournament?: { tier?: string | null } | null };
export type LabForecast = { id: string; glicko: number; ensemble: number; ensembleV2: number; features: Record<string, number>; featuresV2: Record<string, number>; rdA: number; rdB: number; trainRows: number };

const need = (f: string) => (f === "BO1" ? 1 : f === "BO5" ? 3 : 2);
const durMs = (f: string) => (f === "BO1" ? 2 : f === "BO5" ? 8 : 5) * 3600_000;
const E = (ra: number, rb: number) => 1 / (1 + Math.pow(10, (rb - ra) / 400));

function validFinished(m: LabMatch): m is LabMatch & { team1_id: string; team2_id: string; team1_score: number; team2_score: number } {
  const f = String(m.format ?? "").toUpperCase();
  return !!m.team1_id && !!m.team2_id && m.team1_id !== m.team2_id && ["BO1", "BO3", "BO5"].includes(f) &&
    m.team1_score != null && m.team2_score != null && Math.max(m.team1_score, m.team2_score) === need(f) &&
    Number.isFinite(Date.parse(m.scheduled_at));
}

export function buildSeriesLabForecasts(history: readonly LabMatch[], targets: readonly LabTarget[], cutoff: number): LabForecast[] {
  const games = history.filter(validFinished).map((m) => {
    const f = String(m.format).toUpperCase();
    return { m, f, at: Date.parse(m.scheduled_at), avail: Date.parse(m.scheduled_at) + durMs(f), y: m.team1_score > m.team2_score ? 1 : 0 };
  }).filter((g) => g.avail <= cutoff).sort((x, y) => x.at - y.at || x.m.id.localeCompare(y.m.id));
  const elo = new Map<string, number>();
  const gl = new Glicko(GLICKO_PARAMS);
  const played = new Map<string, number[]>();
  const queue: typeof games = [];
  const X: number[][] = [], Y: number[] = [];
  const ctxFor = (a: string, b: string, at: number, tier: string | null, format: string | null) => {
    const h = (t: string) => (played.get(t) ?? []).filter((x) => x < at);
    const ha = h(a), hb = h(b);
    return contextFeatures({
      restHoursA: ha.length ? (at - ha[ha.length - 1]!) / 3600_000 : null, restHoursB: hb.length ? (at - hb[hb.length - 1]!) / 3600_000 : null,
      load48hA: ha.filter((x) => at - x <= 48 * 3600_000).length, load48hB: hb.filter((x) => at - x <= 48 * 3600_000).length, tier, format,
    });
  };
  const apply = (until: number) => {
    queue.sort((x, y) => x.avail - y.avail);
    while (queue.length && queue[0]!.avail <= until) {
      const g = queue.shift()!;
      const a = g.m.team1_id, b = g.m.team2_id, ra = elo.get(a) ?? 1500, rb = elo.get(b) ?? 1500, e = E(ra, rb);
      elo.set(a, ra + 24 * (g.y - e)); elo.set(b, rb - 24 * (g.y - e));
      gl.update(a, b, g.y === 1, g.at);
    }
  };
  for (const g of games) {
    apply(g.at);
    const a = g.m.team1_id, b = g.m.team2_id;
    X.push([logit(E(elo.get(a) ?? 1500, elo.get(b) ?? 1500)), logit(gl.win(a, b, g.at)), ...ctxFor(a, b, g.at, g.m.tournament?.tier ?? null, g.f)]);
    Y.push(g.y);
    for (const t of [a, b]) played.set(t, [...(played.get(t) ?? []).slice(-10), g.at]);
    queue.push(g);
  }
  apply(cutoff);
  const model = fitLogistic(X, Y, ENSEMBLE_FEATURES);
  const modelV2 = fitSymmetric(X.map((x) => v2Row(x[0]!, x[1]!, x.slice(2))), Y);
  return targets.map((t) => {
    const at = Date.parse(t.scheduled_at);
    const asOf = Math.min(at, cutoff);
    const pElo = E(elo.get(t.team1_id) ?? 1500, elo.get(t.team2_id) ?? 1500);
    const pGl = gl.win(t.team1_id, t.team2_id, asOf);
    const x = [logit(pElo), logit(pGl), ...ctxFor(t.team1_id, t.team2_id, at, t.tournament?.tier ?? null, String(t.format ?? "").toUpperCase())];
    const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
    const x2 = v2Row(x[0]!, x[1]!, x.slice(2));
    return {
      id: t.id, glicko: r6(Math.min(0.99, Math.max(0.01, pGl))), ensemble: r6(predictLogistic(model, x)),
      ensembleV2: r6(predictLogistic(modelV2, x2)),
      features: Object.fromEntries(ENSEMBLE_FEATURES.map((nm, i) => [nm, r6(x[i]!)])),
      featuresV2: Object.fromEntries(ENSEMBLE_V2_NAMES.map((nm, i) => [nm, r6(x2[i]!)])),
      rdA: Math.round(gl.get(t.team1_id, asOf).rd), rdB: Math.round(gl.get(t.team2_id, asOf).rd), trainRows: X.length,
    };
  });
}
