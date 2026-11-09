import { describe, expect, it } from "vitest";
import {
  MARKET_CORRECTION_PARAMS,
  NO_CORRECTION,
  chronoSplit,
  correctedProbability,
  correctionMovement,
  fairFromBook,
  fitCorrection,
  gateBeta,
  logLoss,
  logit,
  meanLogLoss,
  pairedBootstrap,
  selectLambda,
  sigmoid,
  type FitRow,
} from "./market-correction";

/** Deterministic synthetic data: y ~ Bernoulli(sigmoid(logit m + trueBeta·d)). */
function synth(n: number, trueBeta: number, seed = 7): FitRow[] {
  let s = seed;
  const rnd = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const rows: FitRow[] = [];
  for (let i = 0; i < n; i++) {
    const market = 0.2 + 0.6 * rnd();
    const d = (rnd() - 0.5) * 3;
    const model = sigmoid(logit(market) + d);
    const p = sigmoid(logit(market) + trueBeta * (logit(model) - logit(market)));
    rows.push({ market, model, y: rnd() < p ? 1 : 0 });
  }
  return rows;
}

describe("fairFromBook", () => {
  it("normalises midpoints, removing the margin", () => {
    expect(fairFromBook({ ask1: 0.62, bid1: 0.6, ask2: 0.42, bid2: 0.4 })).toBeCloseTo(
      0.61 / 1.02,
      12,
    );
  });
  it("rejects missing sides, crossed books and wide spreads", () => {
    expect(fairFromBook({ ask1: 0.6, bid1: null, ask2: 0.42, bid2: 0.4 })).toBeNull();
    expect(fairFromBook({ ask1: 0.6, bid1: 0.61, ask2: 0.42, bid2: 0.4 })).toBeNull();
    expect(fairFromBook({ ask1: 0.7, bid1: 0.55, ask2: 0.42, bid2: 0.4 })).toBeNull();
    expect(fairFromBook({ ask1: 0.6, bid1: 0.5, ask2: 0.5, bid2: 0.4 })).not.toBeNull();
  });
});

describe("correctedProbability", () => {
  it("β = 0 returns the market (EV 0) and β = 1 returns the model", () => {
    expect(correctedProbability(0.63, 0.4, NO_CORRECTION)).toBeCloseTo(0.63, 12);
    expect(correctedProbability(0.63, 0.4, { beta: 1, intercept: 0 })).toBeCloseTo(0.4, 12);
  });
  it("moves monotonically toward the model in logit space", () => {
    const half = correctedProbability(0.5, 0.8, { beta: 0.5, intercept: 0 });
    expect(half).toBeCloseTo(sigmoid(0.5 * logit(0.8)), 12);
    expect(half).toBeGreaterThan(0.5);
    expect(half).toBeLessThan(0.8);
  });
  it("is symmetric under swapping the team sides", () => {
    const c = { beta: 0.3, intercept: 0 };
    expect(correctedProbability(0.7, 0.55, c)).toBeCloseTo(
      1 - correctedProbability(0.3, 0.45, c),
      12,
    );
  });
  it("reports the movement in percentage points", () => {
    const mv = correctionMovement(0.6, 0.6, { beta: 0.7, intercept: 0 });
    expect(mv.deltaPp).toBeCloseTo(0, 10);
    expect(correctionMovement(0.5, 0.9, NO_CORRECTION).deltaPp).toBe(0);
  });
});

describe("fitCorrection", () => {
  it("recovers a real β on large synthetic data", () => {
    const fit = fitCorrection(synth(20_000, 0.6), { lambda: 1 });
    expect(fit.converged).toBe(true);
    expect(fit.beta).toBeGreaterThan(0.5);
    expect(fit.beta).toBeLessThan(0.7);
    expect(fit.z!).toBeGreaterThan(MARKET_CORRECTION_PARAMS.zCrit);
  });
  it("finds β ≈ 0 when the model carries no information beyond the market", () => {
    const fit = fitCorrection(synth(20_000, 0), { lambda: 1 });
    expect(Math.abs(fit.beta)).toBeLessThan(0.06);
  });
  it("L2 shrinks β toward 0 as λ grows", () => {
    const rows = synth(80, 0.8, 11);
    const b = [0.25, 4, 64, 10_000].map((lambda) => Math.abs(fitCorrection(rows, { lambda }).beta));
    for (let i = 1; i < b.length; i++) expect(b[i]!).toBeLessThanOrEqual(b[i - 1]! + 1e-12);
    expect(b[3]!).toBeLessThan(0.01);
  });
  it("is at the penalised optimum (gradient ≈ 0)", () => {
    const rows = synth(300, 0.4, 3),
      lambda = 2;
    const fit = fitCorrection(rows, { lambda });
    let g = lambda * fit.beta;
    for (const r of rows) {
      const d = logit(r.model) - logit(r.market);
      g += (correctedProbability(r.market, r.model, fit) - r.y) * d;
    }
    expect(Math.abs(g)).toBeLessThan(1e-6);
  });
  it("fits an intercept only when declared", () => {
    const rows = synth(500, 0.3, 5).map((r) => ({ ...r, y: 1 as const }));
    expect(fitCorrection(rows, { lambda: 1 }).intercept).toBe(0);
    expect(fitCorrection(rows, { lambda: 1, fitIntercept: true }).intercept).toBeGreaterThan(0);
  });
});

describe("gateBeta (β not significant → β = 0, EV 0)", () => {
  const base = fitCorrection(synth(20_000, 0.6), { lambda: 1 });
  it("keeps a significant positive β that also improved validation", () => {
    const g = gateBeta({ fit: base, validationImproved: true });
    expect(g.kept).toBe(true);
    expect(g.beta).toBe(base.beta);
  });
  it("forces β = 0 without validation gain, with a small sample, negative β or low z", () => {
    expect(gateBeta({ fit: base, validationImproved: false })).toMatchObject({
      kept: false,
      beta: 0,
    });
    expect(gateBeta({ fit: { ...base, n: 10 }, validationImproved: true })).toMatchObject({
      kept: false,
      beta: 0,
    });
    expect(
      gateBeta({ fit: { ...base, beta: -0.5, z: -20 }, validationImproved: true }),
    ).toMatchObject({ kept: false, beta: 0 });
    expect(gateBeta({ fit: { ...base, z: 2.5 }, validationImproved: true })).toMatchObject({
      kept: false,
      beta: 0,
    });
  });
  it("a gated-out correction scores exactly like the market", () => {
    const rows = synth(50, 0.2, 9);
    const g = gateBeta({ fit: fitCorrection(rows, { lambda: 4 }), validationImproved: false });
    const market = rows.reduce((s, r) => s + logLoss(r.market, r.y), 0) / rows.length;
    expect(meanLogLoss(rows, g)).toBeCloseTo(market, 12);
  });
});

describe("selectLambda / split / bootstrap", () => {
  it("chooses λ on validation and breaks ties toward more shrinkage", () => {
    const rows = synth(400, 0, 13);
    const { train, validation } = chronoSplit(rows);
    const { best, tried } = selectLambda(train, validation);
    expect(tried).toHaveLength(MARKET_CORRECTION_PARAMS.lambdaGrid.length);
    expect(best.validationLogLoss).toBeLessThanOrEqual(
      Math.min(...tried.map((t) => t.validationLogLoss)) + 1e-12,
    );
    const flat = selectLambda([], validation);
    expect(flat.best.lambda).toBe(64);
  });
  it("splits 60/20/20 in order", () => {
    const s = chronoSplit(Array.from({ length: 105 }, (_, i) => i));
    expect([s.train.length, s.validation.length, s.test.length]).toEqual([63, 21, 21]);
    expect(s.validation[0]).toBe(63);
    expect(s.test[0]).toBe(84);
  });
  it("paired bootstrap is deterministic and brackets the mean", () => {
    const d = Array.from({ length: 60 }, (_, i) => Math.sin(i) * 0.1 - 0.01);
    const a = pairedBootstrap(d, 2000, 1)!,
      b = pairedBootstrap(d, 2000, 1)!;
    expect(a).toEqual(b);
    expect(a.lower).toBeLessThanOrEqual(a.mean);
    expect(a.upper).toBeGreaterThanOrEqual(a.mean);
    expect(pairedBootstrap([0, 0, 0])).toEqual({ mean: 0, lower: 0, upper: 0 });
    expect(pairedBootstrap([])).toBeNull();
  });
});
