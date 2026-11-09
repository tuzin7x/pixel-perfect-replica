/**
 * Calibration of recorded forecasts (pure). "When the model says 65%, does
 * the chosen side win about 65% of the time?" Works on settled rows only,
 * with the probability of the CHOSEN side (>= 0.5). Odds never enter.
 */
export type CalibRow = { p: number; won: boolean; at?: string | null };
export type CalibBand = { lo: number; hi: number; n: number; meanP: number | null; hit: number | null; gap: number | null };
export type CalibReport = {
  n: number; brier: number | null; logLoss: number | null; hit: number | null; meanP: number | null;
  /** Expected calibration error (weighted |hit - meanP| over bands). */
  ece: number | null;
  bands: CalibBand[];
  /** Recent window (last `recentN` rows) vs everything before, for drift alerts. */
  recent: { n: number; hit: number | null; meanP: number | null } | null;
  alert: "ok" | "overconfident" | "underconfident" | "degrading" | "insufficient";
  /** 95% Wilson interval of the hit rate: the honest uncertainty of small samples. */
  hitCi: { lo: number; hi: number } | null;
  /** Settled rows still missing before alerts are meaningful (0 when n >= MIN_N). */
  missing: number;
};
export const CALIB_MIN_N = 30;
export function wilson(k: number, n: number): { lo: number; hi: number } | null {
  if (!n) return null;
  const z = 1.96, p = k / n, d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n), m = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return { lo: Math.max(0, (c - m) / d), hi: Math.min(1, (c + m) / d) };
}

const BANDS: [number, number][] = [[0.5, 0.55], [0.55, 0.6], [0.6, 0.65], [0.65, 0.7], [0.7, 0.8], [0.8, 1.0001]];

export function calibrationReport(rows: readonly CalibRow[], recentN = 30): CalibReport {
  const xs = rows.filter((r) => Number.isFinite(r.p) && r.p >= 0.5 && r.p < 1)
    .slice().sort((a, b) => (a.at ?? "").localeCompare(b.at ?? ""));
  const n = xs.length;
  if (!n) return { n: 0, brier: null, logLoss: null, hit: null, meanP: null, ece: null, bands: BANDS.map(([lo, hi]) => ({ lo, hi, n: 0, meanP: null, hit: null, gap: null })), recent: null, alert: "insufficient", hitCi: null, missing: CALIB_MIN_N };
  const y = (r: CalibRow) => (r.won ? 1 : 0);
  const clamp = (p: number) => Math.min(0.999, Math.max(0.001, p));
  const brier = xs.reduce((s, r) => s + (r.p - y(r)) ** 2, 0) / n;
  const logLoss = xs.reduce((s, r) => s - (r.won ? Math.log(clamp(r.p)) : Math.log(1 - clamp(r.p))), 0) / n;
  const hit = xs.filter((r) => r.won).length / n;
  const meanP = xs.reduce((s, r) => s + r.p, 0) / n;
  const bands = BANDS.map(([lo, hi]) => {
    const b = xs.filter((r) => r.p >= lo && r.p < hi);
    if (!b.length) return { lo, hi, n: 0, meanP: null, hit: null, gap: null };
    const mp = b.reduce((s, r) => s + r.p, 0) / b.length, h = b.filter((r) => r.won).length / b.length;
    return { lo, hi, n: b.length, meanP: mp, hit: h, gap: h - mp };
  });
  const ece = bands.reduce((s, b) => s + (b.n && b.gap != null ? (b.n / n) * Math.abs(b.gap) : 0), 0);
  const tail = n > recentN ? xs.slice(-recentN) : null;
  const recent = tail ? { n: tail.length, hit: tail.filter((r) => r.won).length / tail.length, meanP: tail.reduce((s, r) => s + r.p, 0) / tail.length } : null;
  // Alert only on sample sizes where a gap is more than noise (~2 standard errors).
  const se = Math.sqrt(Math.max(0.0001, meanP * (1 - meanP)) / n);
  let alert: CalibReport["alert"] = n < CALIB_MIN_N ? "insufficient" : "ok";
  if (n >= CALIB_MIN_N && hit < meanP - 2 * se) alert = "overconfident";
  else if (n >= CALIB_MIN_N && hit > meanP + 2 * se) alert = "underconfident";
  if (alert === "ok" && recent && recent.hit != null && recent.meanP != null) {
    const seR = Math.sqrt(Math.max(0.0001, recent.meanP * (1 - recent.meanP)) / recent.n);
    if (recent.hit < recent.meanP - 2 * seR) alert = "degrading";
  }
  return { n, brier, logLoss, hit, meanP, ece, bands, recent, alert,
    hitCi: wilson(xs.filter((r) => r.won).length, n), missing: Math.max(0, CALIB_MIN_N - n) };
}

/** Probability of the chosen side from a team1 probability and the pick. */
export function chosenSideProbability(p1: number, pickedTeam1: boolean): number {
  return pickedTeam1 ? p1 : 1 - p1;
}

/** Rule-set rank frozen in a record: `inputs.policyVersion` "p5-2026-11-09" -> 5.
 * Records from before the field existed (rules up to 2026-11-09) return null. */
export function policyRank(inputs: unknown): number | null {
  const v = inputs && typeof inputs === "object" && !Array.isArray(inputs) ? (inputs as Record<string, unknown>)["policyVersion"] : null;
  const m = typeof v === "string" ? /^p(\d+)(?:-|$)/.exec(v) : null;
  return m ? Number(m[1]) : null;
}
