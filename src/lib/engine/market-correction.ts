/**
 * Market correction (research, "apostas de valor" track only). The closing
 * market is the prior; a recorded model can only nudge it:
 *
 *   p = sigmoid(logit(m) + α + β·(logit(model) − logit(m)))
 *
 * where m is the market's no-margin fair probability (normalised book
 * midpoints) and `model` a probability recorded before kickoff. β = 0 returns
 * the market itself (EV 0); β = 1 (α = 0) returns the model. α is fitted only
 * when declared up front (`fitIntercept`), because team1/team2 order carries
 * no home advantage in CS2.
 *
 * β is learnt by penalised maximum likelihood (L2, declared before the test)
 * and kept only if it passes a pre-registered gate (`gateBeta`); otherwise it
 * is forced to 0. Odds never feed the existing pick tiers: this module is for
 * the separate value track and for evaluation. Pure functions, no I/O.
 */
import { bootstrapMeans } from "./paired-bootstrap";

export const MARKET_CORRECTION_VERSION = "market-correction-v1/beta-l2-noint";

/** Pre-registered 2026-11-09 (docs/agents/diario-decisoes.md) before the test was read. */
export const MARKET_CORRECTION_PARAMS = {
  /** Probabilities are clamped to [clamp, 1 − clamp] for logits and log loss. */
  clamp: 0.01,
  fitIntercept: false,
  lambdaGrid: [0.25, 1, 4, 16, 64] as readonly number[],
  /** Bonferroni two-sided 0.05 over 13 models: Φ⁻¹(1 − 0.05/26) ≈ 3.03. */
  zCrit: 3.03,
  minFitN: 30,
  /** Max ask − bid per side for a book to count as a price. */
  maxSpread: 0.1,
  bootstrapB: 10_000,
  seed: 20261109,
} as const;

export type Correction = { beta: number; intercept: number };
export const NO_CORRECTION: Correction = { beta: 0, intercept: 0 };

export const clampP = (p: number, eps: number = MARKET_CORRECTION_PARAMS.clamp): number =>
  Math.min(1 - eps, Math.max(eps, p));
export const logit = (p: number, eps: number = MARKET_CORRECTION_PARAMS.clamp): number => {
  const q = clampP(p, eps);
  return Math.log(q / (1 - q));
};
export const sigmoid = (x: number): number =>
  x >= 0 ? 1 / (1 + Math.exp(-x)) : Math.exp(x) / (1 + Math.exp(x));

export type Book = {
  ask1: number | null;
  bid1: number | null;
  ask2: number | null;
  bid2: number | null;
};

const price = (x: number | null): x is number =>
  typeof x === "number" && Number.isFinite(x) && x > 0 && x < 1;

/** No-margin fair P(team1): normalised book midpoints. Null unless both sides have a real book (bid ≤ ask, spread ≤ maxSpread). */
export function fairFromBook(
  b: Book,
  maxSpread: number = MARKET_CORRECTION_PARAMS.maxSpread,
): number | null {
  if (!price(b.ask1) || !price(b.bid1) || !price(b.ask2) || !price(b.bid2)) return null;
  if (b.bid1 > b.ask1 || b.bid2 > b.ask2) return null;
  if (b.ask1 - b.bid1 > maxSpread + 1e-12 || b.ask2 - b.bid2 > maxSpread + 1e-12) return null;
  const m1 = (b.ask1 + b.bid1) / 2,
    m2 = (b.ask2 + b.bid2) / 2;
  return m1 / (m1 + m2);
}

/** Corrected P(team1). With β = 0 and α = 0 this is exactly the (clamped) market. */
export function correctedProbability(
  market: number,
  model: number,
  c: Correction,
  eps: number = MARKET_CORRECTION_PARAMS.clamp,
): number {
  const lm = logit(market, eps);
  if (c.beta === 0 && c.intercept === 0) return clampP(market, eps);
  return sigmoid(lm + c.intercept + c.beta * (logit(model, eps) - lm));
}

/** How much the correction moved the market, for the per-fixture report. */
export function correctionMovement(
  market: number,
  model: number,
  c: Correction,
  eps: number = MARKET_CORRECTION_PARAMS.clamp,
) {
  const p = correctedProbability(market, model, c, eps);
  const base = clampP(market, eps);
  return {
    probability1: p,
    market1: base,
    deltaPp: (p - base) * 100,
    modelGapPp: (clampP(model, eps) - base) * 100,
  };
}

export const logLoss = (
  p: number,
  y: 0 | 1,
  eps: number = MARKET_CORRECTION_PARAMS.clamp,
): number => {
  const q = clampP(p, eps);
  return -(y * Math.log(q) + (1 - y) * Math.log(1 - q));
};

export type FitRow = { market: number; model: number; y: 0 | 1 };
export type FitOptions = { lambda: number; fitIntercept?: boolean; eps?: number };
export type FitResult = Correction & {
  lambda: number;
  n: number;
  fitIntercept: boolean;
  /** Wald standard error of β from the penalised Hessian; null when undefined. */
  se: number | null;
  z: number | null;
  converged: boolean;
  iterations: number;
};

/** Penalised NLL: Σ logloss + (λ/2)(β² + α²). Newton–Raphson (convex, so the optimum is unique for λ > 0). */
export function fitCorrection(rows: readonly FitRow[], opts: FitOptions): FitResult {
  const eps = opts.eps ?? MARKET_CORRECTION_PARAMS.clamp;
  const fitIntercept = opts.fitIntercept ?? MARKET_CORRECTION_PARAMS.fitIntercept;
  const lambda = opts.lambda;
  if (!(lambda >= 0)) throw new Error("lambda must be >= 0");
  const o = rows.map((r) => logit(r.market, eps));
  const d = rows.map((r, i) => logit(r.model, eps) - o[i]!);
  let beta = 0,
    alpha = 0,
    converged = false,
    it = 0;
  let hbb = lambda,
    hba = 0,
    haa = lambda;
  for (it = 1; it <= 100; it++) {
    let gb = lambda * beta,
      ga = fitIntercept ? lambda * alpha : 0;
    hbb = lambda;
    hba = 0;
    haa = fitIntercept ? lambda : 1;
    for (let i = 0; i < rows.length; i++) {
      const p = sigmoid(o[i]! + alpha + beta * d[i]!);
      const r = p - rows[i]!.y,
        w = p * (1 - p);
      gb += r * d[i]!;
      hbb += w * d[i]! * d[i]!;
      if (fitIntercept) {
        ga += r;
        haa += w;
        hba += w * d[i]!;
      }
    }
    let sb: number,
      sa = 0;
    if (fitIntercept) {
      const det = hbb * haa - hba * hba;
      if (!(det > 1e-12)) break;
      sb = (haa * gb - hba * ga) / det;
      sa = (hbb * ga - hba * gb) / det;
    } else {
      if (!(hbb > 1e-12)) break;
      sb = gb / hbb;
    }
    beta -= sb;
    alpha -= sa;
    if (Math.abs(sb) < 1e-10 && Math.abs(sa) < 1e-10) {
      converged = true;
      break;
    }
  }
  let se: number | null = null;
  if (fitIntercept) {
    const det = hbb * haa - hba * hba;
    if (det > 1e-12) se = Math.sqrt(haa / det);
  } else if (hbb > 1e-12) se = Math.sqrt(1 / hbb);
  return {
    beta,
    intercept: fitIntercept ? alpha : 0,
    lambda,
    n: rows.length,
    fitIntercept,
    se,
    z: se ? beta / se : null,
    converged,
    iterations: it,
  };
}

export const meanLogLoss = (
  rows: readonly FitRow[],
  c: Correction,
  eps: number = MARKET_CORRECTION_PARAMS.clamp,
): number =>
  rows.length
    ? rows.reduce(
        (s, r) => s + logLoss(correctedProbability(r.market, r.model, c, eps), r.y, eps),
        0,
      ) / rows.length
    : NaN;

/** Choose λ on validation only: lowest validation log loss of the train fit; ties go to the larger λ (more shrinkage). */
export function selectLambda(
  train: readonly FitRow[],
  validation: readonly FitRow[],
  grid: readonly number[] = MARKET_CORRECTION_PARAMS.lambdaGrid,
  opts: { fitIntercept?: boolean; eps?: number } = {},
) {
  const tried = grid.map((lambda) => {
    const fit = fitCorrection(train, { lambda, ...opts });
    return { lambda, fit, validationLogLoss: meanLogLoss(validation, fit, opts.eps) };
  });
  let best = tried[0]!;
  for (const t of tried)
    if (
      t.validationLogLoss < best.validationLogLoss - 1e-12 ||
      (Math.abs(t.validationLogLoss - best.validationLogLoss) <= 1e-12 && t.lambda > best.lambda)
    )
      best = t;
  return { best, tried };
}

export type GateInput = { fit: FitResult; validationImproved: boolean };
export type GateResult = Correction & { kept: boolean; reason: string };

/** "β not significant → β = 0 (EV 0)". Pre-registered rule; a negative β is never kept. */
export function gateBeta(
  { fit, validationImproved }: GateInput,
  opts: { zCrit?: number; minFitN?: number } = {},
): GateResult {
  const zCrit = opts.zCrit ?? MARKET_CORRECTION_PARAMS.zCrit;
  const minFitN = opts.minFitN ?? MARKET_CORRECTION_PARAMS.minFitN;
  const zero = (reason: string): GateResult => ({ beta: 0, intercept: 0, kept: false, reason });
  if (fit.n < minFitN) return zero(`amostra de ajuste ${fit.n} < ${minFitN}`);
  if (!fit.converged || fit.z === null) return zero("ajuste não convergiu");
  if (!validationImproved) return zero("não melhorou o mercado na validação");
  if (!(fit.beta > 0)) return zero("β ≤ 0");
  if (fit.z < zCrit) return zero(`z = ${fit.z.toFixed(2)} < ${zCrit}`);
  return {
    beta: fit.beta,
    intercept: fit.intercept,
    kept: true,
    reason: `z = ${fit.z.toFixed(2)} ≥ ${zCrit}`,
  };
}

/** Deterministic paired bootstrap of the mean of per-fixture differences (percentile IC95).
 * Resampling is the shared core `bootstrapMeans` (engine/paired-bootstrap.ts); this wrapper
 * keeps the research studies' own conventions (quantile index floor(f·B), n = 1 gives a
 * zero-width interval), so their published numbers are unchanged. */
export function pairedBootstrap(
  diffs: readonly number[],
  B: number = MARKET_CORRECTION_PARAMS.bootstrapB,
  seed: number = MARKET_CORRECTION_PARAMS.seed,
) {
  const n = diffs.length;
  if (n === 0) return null;
  const mean = diffs.reduce((a, b) => a + b, 0) / n;
  if (n < 2) return { mean, lower: mean, upper: mean };
  const means = bootstrapMeans(diffs, B, seed);
  return {
    mean,
    lower: means[Math.floor(0.025 * B)]!,
    upper: means[Math.min(B - 1, Math.floor(0.975 * B))]!,
  };
}

/** Chronological 60/20/20 by index of an already time-sorted list. */
export function chronoSplit<T>(sorted: readonly T[]): { train: T[]; validation: T[]; test: T[] } {
  const n = sorted.length,
    a = Math.floor(0.6 * n),
    b = Math.floor(0.8 * n);
  return { train: sorted.slice(0, a), validation: sorted.slice(a, b), test: sorted.slice(b) };
}
