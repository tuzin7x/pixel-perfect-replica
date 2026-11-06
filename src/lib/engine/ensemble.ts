/**
 * Calibrated ensemble (research, pure). A small L2-regularised logistic
 * regression over the logits of independent models plus as-of context
 * features (rest, recent load, event tier, format). Fitted ONLY on earlier
 * rows (walk-forward); its output is already calibrated (it is a Platt-style
 * fit), and with zero weights it reduces to 50%. Odds never enter.
 */
export const ENSEMBLE_VERSION = "ensemble-v1";
export type EnsembleModel = { names: string[]; w: number[]; b: number; n: number };

export const logit = (p: number) => { const q = Math.min(0.99, Math.max(0.01, p)); return Math.log(q / (1 - q)); };
const sig = (z: number) => 1 / (1 + Math.exp(-z));

/** Newton-free fit (full-batch gradient descent with L2), deterministic. */
export function fitLogistic(X: readonly number[][], y: readonly number[], names: string[], l2 = 1, iters = 400, lr = 0.5): EnsembleModel {
  const n = X.length, k = names.length;
  const w = new Array(k).fill(0); let b = 0;
  if (!n) return { names, w, b, n };
  for (let it = 0; it < iters; it++) {
    const gw = new Array(k).fill(0); let gb = 0;
    for (let i = 0; i < n; i++) {
      const xi = X[i]!; let z = b;
      for (let j = 0; j < k; j++) z += w[j]! * xi[j]!;
      const e = sig(z) - y[i]!;
      gb += e;
      for (let j = 0; j < k; j++) gw[j] += e * xi[j]!;
    }
    for (let j = 0; j < k; j++) w[j] -= lr * (gw[j]! / n + (l2 / n) * w[j]!);
    b -= lr * (gb / n);
  }
  return { names, w, b, n };
}

export function predictLogistic(m: EnsembleModel, x: readonly number[]): number {
  let z = m.b;
  for (let j = 0; j < m.w.length; j++) z += m.w[j]! * (x[j] ?? 0);
  return Math.min(0.99, Math.max(0.01, sig(z)));
}

/** As-of context features for team a vs b (differences, symmetric, bounded). */
export type ContextInput = {
  restHoursA: number | null; restHoursB: number | null; load48hA: number; load48hB: number;
  tier: string | null; format: string | null;
};
export const CONTEXT_NAMES = ["rest_diff", "load_diff", "tier_top", "bo1"];
export function contextFeatures(c: ContextInput): number[] {
  const rest = (h: number | null) => (h == null ? 0 : Math.min(1, Math.max(0, h / 72)));
  const tier = (c.tier ?? "").toLowerCase();
  return [
    rest(c.restHoursA) - rest(c.restHoursB),
    Math.max(-3, Math.min(3, c.load48hA - c.load48hB)) / 3,
    tier === "s" || tier === "a" ? 1 : 0,
    (c.format ?? "").toUpperCase() === "BO1" ? 1 : 0,
  ];
}
