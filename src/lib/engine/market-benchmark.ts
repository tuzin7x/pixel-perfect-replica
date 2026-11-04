/**
 * Market benchmark (evaluation only). Compares forecasts ALREADY recorded in
 * `shadow_forecasts` with the Polymarket quote observed just before kickoff
 * (`market_kickoff_snapshots`). Odds never feed a model: this module only
 * reads both ledgers after the fact. Pure functions, no I/O.
 *
 * Two questions, answered honestly:
 *  1. Calibration vs market: paired log loss (market − model). Positive means
 *     the model forecast the result better than the market's implied price.
 *  2. Closing-price value test: flat 1-unit simulated stakes on the model's
 *     side ONLY when its probability beats the ask by `minEdge`, priced at the
 *     ask (what one would actually pay), gross of fees. Simulation, not advice.
 */
import { pairedDelta, type V4Format, type V4Row } from "./ai-v4-lab";
import type { ShadowRow } from "./shadow-forecast";

export const MARKET_MIN_EDGE = 0.03;
export const MARKET_MIN_N = 30;

export type MarketSnapshot = {
  match_id: string; team1_id: string; team2_id: string; format: string; scheduled_at: string;
  observed_at: string; team1_ask: number | string | null; team1_bid: number | string | null;
  team2_ask: number | string | null; team2_bid: number | string | null; tradeable: boolean;
};

const num = (x: unknown): number | null => {
  const n = typeof x === "string" ? Number(x) : x;
  return typeof n === "number" && Number.isFinite(n) && n > 0 && n < 1 ? n : null;
};

/** De-vigged implied P(team1) from book mids (ask alone when no bid). Null without both sides. */
export function marketImplied(s: Pick<MarketSnapshot, "team1_ask" | "team1_bid" | "team2_ask" | "team2_bid">): number | null {
  const a1 = num(s.team1_ask), a2 = num(s.team2_ask);
  if (a1 === null || a2 === null) return null;
  const b1 = num(s.team1_bid), b2 = num(s.team2_bid);
  const m1 = b1 !== null && b1 <= a1 ? (a1 + b1) / 2 : a1;
  const m2 = b2 !== null && b2 <= a2 ? (a2 + b2) / 2 : a2;
  return m1 / (m1 + m2);
}

/** A snapshot is usable only if it was observed before kickoff for the same fixture snapshot. */
function usable(s: MarketSnapshot, r: ShadowRow): boolean {
  return s.tradeable && s.team1_id === r.team1_id && s.team2_id === r.team2_id && s.format === r.format &&
    s.scheduled_at === r.scheduled_at && Date.parse(s.observed_at) < Date.parse(s.scheduled_at);
}

export type ValueSim = { bets: number; wins: number; staked: number; profit: number; roi: number | null;
  roi95: { lower: number; upper: number } | null };

/** Deterministic bootstrap CI of the mean of per-bet returns. */
function bootMean(xs: readonly number[], B = 1000, seed = 20261104): { lower: number; upper: number } | null {
  if (xs.length < 2) return null;
  let s = seed;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const means: number[] = [];
  for (let b = 0; b < B; b++) {
    let t = 0;
    for (let i = 0; i < xs.length; i++) t += xs[Math.floor(rnd() * xs.length)]!;
    means.push(t / xs.length);
  }
  means.sort((a, b) => a - b);
  return { lower: means[Math.floor(0.025 * B)]!, upper: means[Math.floor(0.975 * B)]! };
}

export function valueSimulation(items: readonly { p1: number; ask1: number; ask2: number; team1Won: boolean }[], minEdge = MARKET_MIN_EDGE): ValueSim {
  const returns: number[] = [];
  let wins = 0;
  for (const it of items) {
    const edge1 = it.p1 - it.ask1, edge2 = (1 - it.p1) - it.ask2;
    const pickTeam1 = edge1 >= edge2;
    const edge = pickTeam1 ? edge1 : edge2, ask = pickTeam1 ? it.ask1 : it.ask2;
    if (!(edge >= minEdge)) continue;
    const won = pickTeam1 === it.team1Won;
    if (won) wins++;
    returns.push(won ? 1 / ask - 1 : -1);
  }
  const profit = returns.reduce((a, b) => a + b, 0);
  return { bets: returns.length, wins, staked: returns.length, profit,
    roi: returns.length ? profit / returns.length : null, roi95: bootMean(returns) };
}

export type ModelVsMarket = {
  version: string; n: number;
  modelLogLoss: number | null; marketLogLoss: number | null;
  modelAccuracy: number | null; marketAccuracy: number | null;
  /** market − model; positive = model better. */
  deltaLogLoss: { mean: number; lower: number; upper: number } | null;
  verdict: string;
  value: ValueSim;
};

const ll = (p: number, y: 0 | 1) => { const q = Math.min(0.99, Math.max(0.01, p)); return -(y * Math.log(q) + (1 - y) * Math.log(1 - q)); };

/** One entry per model version present in the ledger. Only settled forecasts with a usable pre-kickoff snapshot count. */
export function marketBenchmark(rows: readonly ShadowRow[], snapshots: readonly MarketSnapshot[], versions: readonly string[], minEdge = MARKET_MIN_EDGE): ModelVsMarket[] {
  const snapBy = new Map(snapshots.map(s => [s.match_id, s]));
  return versions.map(version => {
    const pairs = rows.flatMap(r => {
      if (r.model_version !== version || r.outcome !== "settled" || r.team1_won === null) return [];
      const s = snapBy.get(r.match_id);
      if (!s || !usable(s, r)) return [];
      const m = marketImplied(s), a1 = num(s.team1_ask), a2 = num(s.team2_ask);
      if (m === null || a1 === null || a2 === null) return [];
      return [{ r, p: Number(r.team1_prob), m, a1, a2, y: (r.team1_won ? 1 : 0) as 0 | 1 }];
    });
    const n = pairs.length;
    const row = (id: string, at: number, format: string, p: number, y: 0 | 1): V4Row => ({ id, at, format: format as V4Format, p, y, nA: 0, nB: 0 });
    const market = pairs.map(x => row(x.r.match_id, Date.parse(x.r.scheduled_at), x.r.format, x.m, x.y));
    const model = pairs.map(x => row(x.r.match_id, Date.parse(x.r.scheduled_at), x.r.format, x.p, x.y));
    const d = n ? pairedDelta(market, model, 1000).logLoss : null;
    const acc = (k: "p" | "m") => { const dec = pairs.filter(x => x[k] !== 0.5); return dec.length ? dec.filter(x => (x[k] > 0.5) === (x.y === 1)).length / dec.length : null; };
    const verdict = n === 0 ? "sem cotações registradas" : n < MARKET_MIN_N ? "amostra insuficiente" :
      d!.lower > 0 ? "modelo melhor que o mercado (IC95 > 0)" : d!.upper < 0 ? "mercado melhor que o modelo (IC95 < 0)" : "inconclusivo (IC cruza 0)";
    return {
      version, n,
      modelLogLoss: n ? pairs.reduce((s, x) => s + ll(x.p, x.y), 0) / n : null,
      marketLogLoss: n ? pairs.reduce((s, x) => s + ll(x.m, x.y), 0) / n : null,
      modelAccuracy: acc("p"), marketAccuracy: acc("m"),
      deltaLogLoss: d, verdict,
      value: valueSimulation(pairs.map(x => ({ p1: x.p, ask1: x.a1, ask2: x.a2, team1Won: x.y === 1 })), minEdge),
    };
  });
}
