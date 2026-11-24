/**
 * "Chance pelo placar" (owner 2026-11-24, in test): the chance of team 1 winning the SERIES from the official live
 * score alone (maps + rounds of the current map), starting from the pre-match strength (the market's opening price
 * turned into a per-round win rate). Compared with the live market price it shows when the price goes against the
 * score — a technical sign that someone knows something. Pure math, display only: never a pick, a result or a
 * settlement input (R03/R52); it becomes anything more only after a pre-registered test.
 *
 * CS2 rules: a map is first to 13 (MR12); at 12-12 overtime is played in blocks of 6 rounds, first to 4 in the block,
 * and a 3-3 block starts another block.
 */

const clampP = (p: number) => Math.min(0.999, Math.max(0.001, p));

/** Overtime from block score (ia, ib): win before 3-3, chance of reaching 3-3, then restart. */
function overtime(ia: number, ib: number, p: number): number {
  // g/h from (x, y): g = win before 3-3, h = reach 3-3 (absorbing).
  const memo = new Map<string, [number, number]>();
  const gh = (x: number, y: number): [number, number] => {
    if (x >= 4) return [1, 0];
    if (y >= 4) return [0, 0];
    if (x === 3 && y === 3) return [0, 1];
    const k = `${x},${y}`;
    const hit = memo.get(k);
    if (hit) return hit;
    const w = gh(x + 1, y), l = gh(x, y + 1);
    const r: [number, number] = [p * w[0] + (1 - p) * l[0], p * w[1] + (1 - p) * l[1]];
    memo.set(k, r);
    return r;
  };
  const [g0, h0] = gh(0, 0);
  const restart = h0 < 1 ? g0 / (1 - h0) : 0.5;
  const [g, h] = gh(ia, ib);
  return g + h * restart;
}

/** Chance team 1 wins the map from rounds (a, b), each round won with probability p. */
export function mapWinProb(a: number, b: number, p: number): number {
  p = clampP(p);
  if (a >= 12 && b >= 12) {
    const k = Math.floor((Math.min(a, b) - 12) / 3);
    const ia = a - 12 - 3 * k, ib = b - 12 - 3 * k;
    if (ia >= 4) return 1;
    if (ib >= 4) return 0;
    return overtime(ia, ib, p);
  }
  const memo = new Map<string, number>();
  const f = (x: number, y: number): number => {
    if (x >= 12 && y >= 12) return overtime(0, 0, p);
    if (x >= 13) return 1;
    if (y >= 13) return 0;
    const k = `${x},${y}`;
    const hit = memo.get(k);
    if (hit !== undefined) return hit;
    const v = p * f(x + 1, y) + (1 - p) * f(x, y + 1);
    memo.set(k, v);
    return v;
  };
  return f(a, b);
}

/** Chance team 1 wins the series from maps (ma, mb), each future map won with probability q. */
export function seriesFromMaps(ma: number, mb: number, bestOf: 1 | 3 | 5, q: number): number {
  const need = (bestOf + 1) / 2;
  const f = (x: number, y: number): number => (x >= need ? 1 : y >= need ? 0 : q * f(x + 1, y) + (1 - q) * f(x, y + 1));
  return f(ma, mb);
}

/** Per-round win rate that reproduces the pre-match series chance (bisection; neutral 50% without a price). */
export function roundRateFromSeries(preA: number | null | undefined, bestOf: 1 | 3 | 5): number {
  if (preA == null || !(preA > 0 && preA < 1)) return 0.5;
  const target = Math.min(0.97, Math.max(0.03, preA));
  let lo = 0.3, hi = 0.7;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (seriesFromMaps(0, 0, bestOf, mapWinProb(0, 0, mid)) < target) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

export interface LiveScore { maps: { t1: number; t2: number }; rounds: { t1: number; t2: number } | null; bestOf: 1 | 3 | 5 }

/** Chance team 1 wins the series from the live score, starting from the pre-match chance `preA`. */
export function scoreWinProb(s: LiveScore, preA: number | null | undefined): number {
  const p = roundRateFromSeries(preA, s.bestOf);
  const q = mapWinProb(0, 0, p);
  const need = (s.bestOf + 1) / 2;
  if (s.maps.t1 >= need) return 1;
  if (s.maps.t2 >= need) return 0;
  if (!s.rounds) return seriesFromMaps(s.maps.t1, s.maps.t2, s.bestOf, q);
  const m = mapWinProb(s.rounds.t1, s.rounds.t2, p);
  return m * seriesFromMaps(s.maps.t1 + 1, s.maps.t2, s.bestOf, q) + (1 - m) * seriesFromMaps(s.maps.t1, s.maps.t2 + 1, s.bestOf, q);
}

/** Market chance of team 1 from the two best asks (normalised, so the margin does not count). */
export function marketChance(askA: number | null | undefined, askB: number | null | undefined): number | null {
  if (!(askA != null && askA > 0 && askA < 1 && askB != null && askB > 0 && askB < 1)) return null;
  return askA / (askA + askB);
}

export type Divergence = "alinhado" | "leve" | "forte";
/** How far the price is from the score (points of probability for team 1). */
export function divergence(score: number, market: number | null): { level: Divergence; points: number } | null {
  if (market === null) return null;
  const points = Math.round((market - score) * 100);
  const a = Math.abs(points);
  return { level: a >= 20 ? "forte" : a >= 10 ? "leve" : "alinhado", points };
}
