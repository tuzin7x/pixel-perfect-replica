/**
 * AI V4 research lab (experimental, never promoted by code).
 * Pure functions: walk-forward ratings with a 24h result embargo, strict
 * chronological train → validation → test protocol, per-format metrics.
 * Inputs are official series results only (no odds, rosters, maps, ranking).
 */
export type V4Format = "BO1" | "BO3" | "BO5";
export type V4Match = { id: string; at: number; a: string; b: string; sa: number; sb: number; format: V4Format };
export type V4Raw = {
  id: string; scheduled_at: string | null; status: string; format: string | null;
  team1_id: string | null; team2_id: string | null; team1_score: number | null; team2_score: number | null;
};

export const V4_EMBARGO_MS = 24 * 3600_000;
const DAY = 86400_000;
const NEED: Record<V4Format, number> = { BO1: 1, BO3: 2, BO5: 3 };

export type Exclusion = "not_finished" | "no_date" | "no_teams" | "same_team" | "bad_format" | "bad_score" | "duplicate_id";

/** Inclusion rules. Dedupe is by provider match id only, never by team name. */
export function prepareMatches(raw: readonly V4Raw[]): { matches: V4Match[]; excluded: Record<Exclusion, number> } {
  const excluded: Record<Exclusion, number> = { not_finished: 0, no_date: 0, no_teams: 0, same_team: 0, bad_format: 0, bad_score: 0, duplicate_id: 0 };
  const seen = new Set<string>();
  const out: V4Match[] = [];
  for (const r of raw) {
    if (seen.has(r.id)) { excluded.duplicate_id++; continue; }
    seen.add(r.id);
    if (r.status !== "finished") { excluded.not_finished++; continue; }
    const at = r.scheduled_at ? Date.parse(r.scheduled_at) : NaN;
    if (!Number.isFinite(at)) { excluded.no_date++; continue; }
    if (!r.team1_id || !r.team2_id) { excluded.no_teams++; continue; }
    if (r.team1_id === r.team2_id) { excluded.same_team++; continue; }
    const f = (r.format ?? "").toUpperCase();
    if (f !== "BO1" && f !== "BO3" && f !== "BO5") { excluded.bad_format++; continue; }
    const sa = r.team1_score, sb = r.team2_score, need = NEED[f];
    const ok = Number.isInteger(sa) && Number.isInteger(sb) && sa! >= 0 && sb! >= 0 &&
      ((sa === need && sb! < need) || (sb === need && sa! < need));
    if (!ok) { excluded.bad_score++; continue; }
    out.push({ id: r.id, at, a: r.team1_id, b: r.team2_id, sa: sa!, sb: sb!, format: f });
  }
  out.sort((x, y) => x.at - y.at || x.id.localeCompare(y.id));
  return { matches: out, excluded };
}

/** P(series win) from an i.i.d. per-map probability. One strength, three formats. */
export function seriesFromMap(p: number, f: V4Format): number {
  const q = 1 - p;
  if (f === "BO1") return p;
  if (f === "BO3") return p * p * (1 + 2 * q);
  return p ** 3 * (1 + 3 * q + 6 * q * q);
}

export type V4Params = {
  family: "elo" | "glicko";
  /** "series": one result per series. "map": each map counts, series via seriesFromMap (pooled formats). */
  unit: "series" | "map";
  k: number; // Elo K, or Glicko RD inflation per day (c)
  halfLifeDays: number; // 0 = no inactivity shrink to the mean
  slot: number; // rating points for the first-listed team (pre-game seeding order)
  temp: number; // logit scale applied to the final probability
};
export const V4_BASELINE: V4Params = { family: "elo", unit: "series", k: 24, halfLifeDays: 0, slot: 0, temp: 1 };

type Team = { r: number; rd: number; n: number; last: number };
const Q = Math.LN10 / 400;
const gRd = (rd: number) => 1 / Math.sqrt(1 + 3 * Q * Q * rd * rd / (Math.PI * Math.PI));
const clamp = (p: number) => Math.min(0.99, Math.max(0.01, p));
const logit = (p: number) => Math.log(p / (1 - p));
const sig = (z: number) => 1 / (1 + Math.exp(-z));

export type V4Row = { id: string; at: number; format: V4Format; p: number; y: 0 | 1; nA: number; nB: number };

/**
 * Walk-forward: each match is predicted from results that cleared the 24h
 * embargo BEFORE its start; its own result is applied only afterwards.
 */
export function walkV4(ms: readonly V4Match[], p: V4Params, forecastOnly?: ReadonlySet<string>): V4Row[] {
  // forecastOnly: fixtures predicted but whose (placeholder) result is never applied.
  const teams = new Map<string, Team>();
  const get = (id: string, now: number) => {
    let t = teams.get(id);
    if (!t) { t = { r: 1500, rd: 350, n: 0, last: now }; teams.set(id, t); }
    return t;
  };
  const strength = (t: Team, now: number) => {
    if (!p.halfLifeDays || !t.n) return t.r;
    const idle = Math.max(0, now - t.last) / DAY;
    return 1500 + (t.r - 1500) * 0.5 ** (idle / p.halfLifeDays);
  };
  const rdAt = (t: Team, now: number) =>
    Math.min(350, Math.sqrt(t.rd * t.rd + p.k * p.k * Math.max(0, now - t.last) / DAY));
  const unitProb = (a: Team, b: Team, now: number, slot: number) => {
    const diff = strength(a, now) + slot - strength(b, now);
    if (p.family === "elo") return 1 / (1 + 10 ** (-diff / 400));
    const g = gRd(Math.sqrt(rdAt(a, now) ** 2 + rdAt(b, now) ** 2));
    return 1 / (1 + 10 ** (-g * diff / 400));
  };
  const apply = (m: V4Match) => {
    const now = m.at;
    const a = get(m.a, now), b = get(m.b, now);
    const y = m.sa > m.sb ? 1 : 0;
    const games = p.unit === "map" ? m.sa + m.sb : 1;
    const scoreA = p.unit === "map" ? m.sa : y;
    if (p.family === "elo") {
      const e = unitProb(a, b, now, 0);
      const d = p.k * (scoreA - games * e);
      const ra = strength(a, now), rb = strength(b, now);
      a.r = ra + d; b.r = rb - d;
    } else {
      const ra = strength(a, now), rb = strength(b, now);
      const rdA = rdAt(a, now), rdB = rdAt(b, now);
      const upd = (r: number, rd: number, ro: number, rdo: number, s: number) => {
        const g = gRd(rdo), e = 1 / (1 + 10 ** (-g * (r - ro) / 400));
        const d2 = 1 / (Q * Q * g * g * games * e * (1 - e));
        const inv = 1 / (rd * rd) + 1 / d2;
        return { r: r + (Q / inv) * g * (s - games * e), rd: Math.max(30, Math.sqrt(1 / inv)) };
      };
      const na = upd(ra, rdA, rb, rdB, scoreA), nb = upd(rb, rdB, ra, rdA, games - scoreA);
      a.r = na.r; a.rd = na.rd; b.r = nb.r; b.rd = nb.rd;
    }
    a.n++; b.n++; a.last = now; b.last = now;
  };
  const out: V4Row[] = [];
  const pending: V4Match[] = [];
  let i = 0;
  for (const m of ms) {
    while (i < pending.length && pending[i]!.at + V4_EMBARGO_MS <= m.at) apply(pending[i++]!);
    const a = get(m.a, m.at), b = get(m.b, m.at);
    let q = unitProb(a, b, m.at, p.slot);
    if (p.unit === "map") q = seriesFromMap(q, m.format);
    if (p.temp !== 1) q = sig(p.temp * logit(clamp(q)));
    out.push({ id: m.id, at: m.at, format: m.format, p: clamp(q), y: m.sa > m.sb ? 1 : 0, nA: a.n, nB: b.n });
    if (!forecastOnly?.has(m.id)) pending.push(m);
  }
  return out;
}

/** Equal-weight logit average of two aligned walks (same ids, same order). */
export function ensembleRows(x: readonly V4Row[], y: readonly V4Row[]): V4Row[] {
  return x.map((r, i) => {
    if (y[i]!.id !== r.id) throw new Error("Ensemble exige as mesmas partidas na mesma ordem.");
    return { ...r, p: clamp(sig((logit(r.p) + logit(y[i]!.p)) / 2)) };
  });
}

/** Wilson score interval for an integer binomial count. Fractional
 * "successes" are rejected: they are not binomial outcomes. */
export function wilson(successes: number, n: number, z = 1.96): { lower: number; upper: number } | null {
  if (!n) return null;
  if (!Number.isInteger(successes) || !Number.isInteger(n) || successes < 0 || successes > n) {
    throw new Error("Wilson exige contagens binomiais inteiras (0 ≤ acertos ≤ n).");
  }
  const ph = successes / n, d = 1 + z * z / n;
  const c = (ph + z * z / (2 * n)) / d, h = (z * Math.sqrt(ph * (1 - ph) / n + z * z / (4 * n * n))) / d;
  return { lower: Math.max(0, c - h), upper: Math.min(1, c + h) };
}

export type V4Metrics = {
  /** All scored games (Brier, log loss, ECE and the descriptive accuracy use all of them). */
  n: number;
  /** Descriptive score: exact 50% counts as half a hit. Fractional; no CI is computed on it. */
  correct: number; accuracy: number | null;
  /** Effective binary picks: games with p ≠ 50% (coin flips are abstentions here). */
  decided: number; decidedCorrect: number; decidedAccuracy: number | null;
  /** Wilson 95% on decidedCorrect / decided only (integer binomial counts). */
  wilson95: { lower: number; upper: number } | null;
  /** decided / n; abstentions = coinFlips. */
  coverage: number | null;
  brier: number | null; logLoss: number | null; ece: number | null;
  favouriteWins: number; underdogWins: number; coinFlips: number;
  bins: { bin: string; n: number; predicted: number; observed: number }[];
};

/**
 * Exact 50% counts as half a hit in the descriptive accuracy (no hidden team1
 * tie-break) and is an abstention for the binary-pick accuracy and its Wilson
 * interval. Probabilities are clamped to [1%, 99%].
 */
export function metricsV4(rows: readonly V4Row[]): V4Metrics {
  const n = rows.length;
  let b = 0, l = 0, fav = 0, dog = 0, flip = 0;
  const edges = [0.5, 0.55, 0.6, 0.65, 0.7, 0.8, 1.0001];
  const bins = edges.slice(0, -1).map((lo, i) => ({ lo, hi: edges[i + 1]!, n: 0, p: 0, o: 0 }));
  for (const r of rows) {
    const q = clamp(r.p);
    b += (q - r.y) ** 2; l += -(r.y * Math.log(q) + (1 - r.y) * Math.log(1 - q));
    if (q === 0.5) flip++;
    else if ((q > 0.5) === (r.y === 1)) fav++; else dog++;
    const f = q >= 0.5 ? q : 1 - q, fy = q >= 0.5 ? r.y : 1 - r.y;
    const bin = bins.find(x => f >= x.lo && f < x.hi)!;
    bin.n++; bin.p += f; bin.o += fy;
  }
  const used = bins.filter(x => x.n);
  const correct = fav + flip / 2, decided = fav + dog;
  return {
    n, correct, accuracy: n ? correct / n : null,
    decided, decidedCorrect: fav, decidedAccuracy: decided ? fav / decided : null,
    wilson95: wilson(fav, decided), coverage: n ? decided / n : null,
    brier: n ? b / n : null, logLoss: n ? l / n : null,
    ece: n ? used.reduce((s, x) => s + (x.n / n) * Math.abs(x.p / x.n - x.o / x.n), 0) : null,
    favouriteWins: fav, underdogWins: dog, coinFlips: flip,
    bins: used.map(x => ({ bin: `${Math.round(x.lo * 100)}–${Math.min(100, Math.round(x.hi * 100))}%`, n: x.n, predicted: x.p / x.n, observed: x.o / x.n })),
  };
}

export function byFormat(rows: readonly V4Row[]): Record<V4Format | "ALL", V4Metrics> {
  return {
    ALL: metricsV4(rows),
    BO1: metricsV4(rows.filter(r => r.format === "BO1")),
    BO3: metricsV4(rows.filter(r => r.format === "BO3")),
    BO5: metricsV4(rows.filter(r => r.format === "BO5")),
  };
}

/** Time cut points by quantile of match start among the scored window. */
export function chronoCuts(rows: readonly V4Row[], fracs: readonly number[]): number[] {
  const ts = rows.map(r => r.at).sort((a, b) => a - b);
  return fracs.map(f => ts[Math.floor(ts.length * f)]!);
}
export const inRange = (rows: readonly V4Row[], from: number, to: number) => rows.filter(r => r.at >= from && r.at < to);

/** Validation-only selection by log loss; ties prefer the baseline-closest (earlier) grid entry. */
export function selectOnValidation<T>(cands: readonly { key: T; rows: V4Row[] }[], from: number, to: number) {
  let best: { key: T; logLoss: number } | null = null;
  for (const c of cands) {
    const ll = metricsV4(inRange(c.rows, from, to)).logLoss ?? Infinity;
    if (!best || ll < best.logLoss - 1e-12) best = { key: c.key, logLoss: ll };
  }
  return best!;
}

/** Paired, day-clustered bootstrap of (baseline − candidate); positive = candidate better. */
export function pairedDelta(base: readonly V4Row[], cand: readonly V4Row[], B = 2000, seed = 20261103) {
  const idx = new Map(cand.map((r, i) => [r.id, i]));
  const pairs = base.flatMap(r => idx.has(r.id) ? [[r, cand[idx.get(r.id)!]!] as const] : []);
  const days = new Map<number, number[]>();
  pairs.forEach(([r], i) => { const d = Math.floor(r.at / DAY); (days.get(d) ?? days.set(d, []).get(d)!).push(i); });
  const groups = [...days.values()];
  const ll = (q: number, y: number) => -(y * Math.log(q) + (1 - y) * Math.log(1 - q));
  const point = (sel: number[]) => {
    let sl = 0, sb = 0;
    for (const i of sel) { const [b, c] = pairs[i]!; sl += ll(b.p, b.y) - ll(c.p, c.y); sb += (b.p - b.y) ** 2 - (c.p - c.y) ** 2; }
    return { ll: sl / sel.length, br: sb / sel.length };
  };
  if (!pairs.length) return { n: 0, logLoss: null, brier: null };
  const all = point(pairs.map((_, i) => i));
  let x = seed >>> 0;
  const rnd = () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; };
  const dl: number[] = [], db: number[] = [];
  for (let k = 0; k < B; k++) {
    const sel: number[] = [];
    for (let g = 0; g < groups.length; g++) sel.push(...groups[Math.floor(rnd() * groups.length)]!);
    const p = point(sel); dl.push(p.ll); db.push(p.br);
  }
  dl.sort((a, b) => a - b); db.sort((a, b) => a - b);
  const q = (a: number[], f: number) => a[Math.floor(f * (a.length - 1))]!;
  return {
    n: pairs.length,
    logLoss: { mean: all.ll, lower: q(dl, 0.025), upper: q(dl, 0.975) },
    brier: { mean: all.br, lower: q(db, 0.025), upper: q(db, 0.975) },
  };
}

/**
 * Selective policy: smallest favourite-probability threshold whose VALIDATION
 * accuracy reaches the target with at least `minN` picks. Applied unchanged to
 * test; coverage and abstentions are always reported alongside accuracy.
 */
export function pickThreshold(validation: readonly V4Row[], target = 0.65, minN = 40): number | null {
  for (let t = 0.5; t <= 0.8 + 1e-9; t += 0.025) {
    const sel = validation.filter(r => Math.max(r.p, 1 - r.p) >= t && r.p !== 0.5);
    if (sel.length < minN) return null;
    const m = metricsV4(sel);
    if ((m.accuracy ?? 0) >= target) return +t.toFixed(3);
  }
  return null;
}
export function applyThreshold(rows: readonly V4Row[], t: number) {
  const sel = rows.filter(r => Math.max(r.p, 1 - r.p) >= t && r.p !== 0.5);
  return { metrics: metricsV4(sel), coverage: rows.length ? sel.length / rows.length : null, abstentions: rows.length - sel.length };
}

export const V4_GRID: V4Params[] = (["series", "map"] as const).flatMap(unit =>
  [8, 12, 16, 24, 32].flatMap(k => [0, 45].flatMap(halfLifeDays => [0, 30].flatMap(slot =>
    [0.85, 1].map(temp => ({ family: "elo" as const, unit, k: unit === "map" ? k / 2 : k, halfLifeDays, slot, temp }))))));
export const V4_GLICKO_GRID: V4Params[] = (["series", "map"] as const).flatMap(unit =>
  [10, 25, 50].flatMap(k => [0, 30].flatMap(slot => [0.85, 1].map(temp => ({ family: "glicko" as const, unit, k, halfLifeDays: 0, slot, temp })))));
