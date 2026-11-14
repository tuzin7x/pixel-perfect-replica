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
export function fitLogistic(X: readonly number[][], y: readonly number[], names: string[], l2 = 1, iters = 400, lr = 0.5, intercept = true): EnsembleModel {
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
    if (intercept) b -= lr * (gb / n);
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

/**
 * ensemble-v2 (audit A3, 2026-11-13): antisymmetric logit. v1 had an intercept and two neutral
 * context terms (tier, BO1) entering the logit directly, so P(A,B)+P(B,A) != 1 (a reproduction
 * gave 0.99 for BOTH orders). v2 keeps only antisymmetric terms and no intercept:
 *   z(A,B) = w . s(A,B) + sum_k v_k * n_k * base(A,B),  s(B,A) = -s(A,B), n_k(B,A) = n_k(A,B)
 * so z(B,A) = -z(A,B) and P(B,A) = 1 - P(A,B) exactly, independent of the team ids. The neutral
 * context (tier, BO1) only scales the model logits. Training adds every row in both orders.
 */
export const ENSEMBLE_V2_VERSION = "ensemble-v2";
export const ENSEMBLE_V2_NAMES = ["elo", "glicko", "rest_diff", "load_diff", "tier_top_x_elo", "tier_top_x_glicko", "bo1_x_elo", "bo1_x_glicko"];
/** v2 row from the two model logits and the v1 context vector [rest_diff, load_diff, tier_top, bo1]. */
export function v2Row(eloLogit: number, glickoLogit: number, ctx: readonly number[]): number[] {
  const [rest, load, tier, bo1] = [ctx[0] ?? 0, ctx[1] ?? 0, ctx[2] ?? 0, ctx[3] ?? 0];
  return [eloLogit, glickoLogit, rest, load, tier * eloLogit, tier * glickoLogit, bo1 * eloLogit, bo1 * glickoLogit];
}
/** The same series seen from the other slot: every v2 feature is antisymmetric. */
export const swapV2 = (x: readonly number[]) => x.map((v) => -v);
export function fitSymmetric(X: readonly number[][], y: readonly number[], l2 = 1, iters = 400, lr = 0.5): EnsembleModel {
  const XX = [...X, ...X.map(swapV2)], yy = [...y, ...y.map((v) => 1 - v)];
  return fitLogistic(XX, yy, ENSEMBLE_V2_NAMES, l2, iters, lr, false);
}
