/**
 * Paired bootstrap of a mean difference (pure, deterministic). Each item is
 * one fixture's loss difference (model − reference); resampling keeps the pair
 * together, so both sides always see the same fixtures. Optional cluster keys
 * (e.g. UTC day) resample whole clusters, because fixtures of the same day
 * share information. With fewer than `minClusters` (default 10) distinct
 * clusters the cluster bootstrap understates the variance (measured 2026-11-09:
 * 43 picks over 4 days gave a NARROWER interval than resampling picks), so it
 * falls back to resampling single pairs and reports `clustered: false`.
 * Fixed seed: the same input always gives the same interval.
 */
export type PairedInterval = { n: number; mean: number; lower: number; upper: number; level: number; clustered: boolean };
export const MIN_CLUSTERS = 10;

export const BOOTSTRAP_SEED = 20261109;

/** Natural log loss of a binary forecast, clamped to [0.01, 0.99] like every other scoreboard. */
export function logLoss(p: number, y: 0 | 1): number {
  const q = Math.min(0.99, Math.max(0.01, p));
  return -(y * Math.log(q) + (1 - y) * Math.log(1 - q));
}

/**
 * `level` is the two-sided coverage (0.95 by default; Bonferroni over k tests
 * uses 1 − 0.05/k). Needs >= 2 items (or >= 2 clusters), else null.
 */
export function pairedBootstrap(diffs: readonly number[], opts: { B?: number | undefined; seed?: number | undefined; level?: number | undefined; clusters?: readonly (string | number)[] | undefined; minClusters?: number | undefined } = {}): PairedInterval | null {
  const B = opts.B ?? 2000, level = opts.level ?? 0.95;
  const xs = diffs.filter(Number.isFinite);
  if (xs.length !== diffs.length) return null;
  const n = xs.length;
  if (n < 2) return null;
  const keys = opts.clusters && opts.clusters.length === n ? opts.clusters : null;
  let groups: number[][] = [];
  if (keys) {
    const at = new Map<string | number, number>();
    keys.forEach((k, i) => { let g = at.get(k); if (g === undefined) { g = groups.length; at.set(k, g); groups.push([]); } groups[g]!.push(i); });
  }
  const clustered = groups.length >= (opts.minClusters ?? MIN_CLUSTERS);
  if (!clustered) groups = xs.map((_, i) => [i]);
  let s = (opts.seed ?? BOOTSTRAP_SEED) >>> 0;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const means: number[] = [];
  for (let b = 0; b < B; b++) {
    let t = 0, c = 0;
    for (let g = 0; g < groups.length; g++) for (const i of groups[Math.floor(rnd() * groups.length)]!) { t += xs[i]!; c++; }
    means.push(t / c);
  }
  means.sort((a, b) => a - b);
  const a = (1 - level) / 2;
  const q = (f: number) => means[Math.min(B - 1, Math.max(0, Math.floor(f * (B - 1))))]!;
  return { n, mean: xs.reduce((u, v) => u + v, 0) / n, lower: q(a), upper: q(1 - a), level, clustered };
}
