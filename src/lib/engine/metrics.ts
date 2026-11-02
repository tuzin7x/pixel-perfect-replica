/**
 * Métricas de avaliação de previsões (backtest).
 * `p` = probabilidade prevista de a equipe A vencer; `outcome` = 1 se A venceu, 0 caso contrário.
 */

export interface Resolved {
  p: number;
  outcome: 0 | 1;
}

const EPS = 1e-15;

export function brierScore(items: Resolved[]): number {
  if (items.length === 0) return Number.NaN;
  return items.reduce((s, { p, outcome }) => s + (p - outcome) ** 2, 0) / items.length;
}

export function logLoss(items: Resolved[]): number {
  if (items.length === 0) return Number.NaN;
  return (
    -items.reduce((s, { p, outcome }) => {
      const q = Math.min(1 - EPS, Math.max(EPS, p));
      return s + (outcome === 1 ? Math.log(q) : Math.log(1 - q));
    }, 0) / items.length
  );
}

/** Acerto: o lado com probabilidade > 0,5 venceu. Previsões exatamente 0,5 são ignoradas. */
export function accuracy(items: Resolved[]): number {
  const decided = items.filter((i) => i.p !== 0.5);
  if (decided.length === 0) return Number.NaN;
  return decided.filter((i) => (i.p > 0.5 ? 1 : 0) === i.outcome).length / decided.length;
}

export interface CalibrationBin {
  from: number;
  to: number;
  count: number;
  meanPredicted: number;
  observedRate: number;
}

export function calibrationBins(items: Resolved[], bins = 10): CalibrationBin[] {
  const out: CalibrationBin[] = [];
  for (let i = 0; i < bins; i++) {
    const from = i / bins;
    const to = (i + 1) / bins;
    const inBin = items.filter((x) => x.p >= from && (i === bins - 1 ? x.p <= to : x.p < to));
    out.push({
      from,
      to,
      count: inBin.length,
      meanPredicted: inBin.length ? inBin.reduce((s, x) => s + x.p, 0) / inBin.length : Number.NaN,
      observedRate: inBin.length ? inBin.reduce((s, x) => s + x.outcome, 0) / inBin.length : Number.NaN,
    });
  }
  return out;
}

/**
 * Probabilidade implícita das odds decimais, sem margem da casa (normalizada).
 * Usada SOMENTE na etapa separada de comparação — nunca alimenta o modelo.
 */
export function impliedFromDecimalOdds(oddsA: number, oddsB: number): { a: number; b: number; overround: number } {
  if (!(oddsA > 1) || !(oddsB > 1)) throw new RangeError("Odds decimais devem ser maiores que 1.");
  const ra = 1 / oddsA;
  const rb = 1 / oddsB;
  const sum = ra + rb;
  return { a: ra / sum, b: rb / sum, overround: sum - 1 };
}
