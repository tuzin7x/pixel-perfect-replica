/**
 * Map-level model v2 (research, pure). Builds on map-v1 with three changes,
 * each predeclared and measured in `scripts/research/map-v2-study.ts`:
 *  1. Round margin: a 13-3 map moves ratings more than a 13-11 one
 *     (margin-of-victory multiplier with autocorrelation correction, capped).
 *  2. Simulated veto: instead of "maps played recently", each team bans its
 *     least preferred map and picks its most preferred one, in the real CS2
 *     veto order (BO1: 6 bans; BO3: ban ban pick pick ban ban decider;
 *     BO5: ban ban pick pick pick pick decider). Preference mixes how often a
 *     team plays a map (comfort) with its modelled edge on it; choices are a
 *     softmax, and both veto orders (who starts) are averaged.
 *  3. Active pool from the data: maps with a meaningful share of recent
 *     professional maps, so a Valve pool change is followed automatically.
 * Output is the full ordered-score distribution (2-0, 2-1, 1-2, 0-2, ...),
 * from which the series probability follows. Only results strictly before
 * the forecast time are used. Odds never enter.
 */
export const MAP_MODEL_V2_VERSION = "map-v2";
export type MapGameV2 = { at: number; a: string; b: string; map: string; aWon: boolean; roundsA?: number | null; roundsB?: number | null };
export type MapModelV2Params = {
  k: number; kMap: number; shrink: number; base: number;
  /** Margin-of-victory strength (0 = map-v1 behaviour). */
  mov: number;
  /** Veto: weight of comfort (log play share) and of modelled edge (logit). */
  comfort: number; edge: number;
  /** Days of history for comfort and for the active pool. */
  recentDays: number; smoothing: number;
  /** Minimum share of recent maps for a map to be in the active pool. */
  poolMinShare: number;
};
/** Chosen on validation only (docs/research/map-v2.md): round margin on;
 * the simulated veto preferences added nothing measurable, so the veto is
 * uniform over the data-derived active pool. */
export const MAP_MODEL_V2_PARAMS: MapModelV2Params = {
  k: 20, kMap: 16, shrink: 8, base: 1500, mov: 1, comfort: 0, edge: 0, recentDays: 120, smoothing: 1, poolMinShare: 0.03,
};
export const SHADOW_MAP_V2 = `${MAP_MODEL_V2_VERSION}/k20-km16-s8-mov1-uniform`;
export type Format = "BO1" | "BO3" | "BO5";
export type ScoreLine = { a: number; b: number; p: number };

const expected = (ra: number, rb: number) => 1 / (1 + Math.pow(10, (rb - ra) / 400));
const logit = (p: number) => Math.log(Math.max(1e-6, p) / Math.max(1e-6, 1 - p));

/** Margin multiplier: 1 at a typical 13-7, larger for blowouts, smaller for
 * overtime-close maps; corrected so favourites do not inflate (538-style). */
export function marginMultiplier(roundsW: number, roundsL: number, ratingDiffWinner: number, mov: number): number {
  if (!(mov > 0) || !Number.isFinite(roundsW) || !Number.isFinite(roundsL) || roundsW <= roundsL) return 1;
  const diff = Math.min(13, roundsW - roundsL);
  const raw = Math.log(1 + diff) / Math.log(7);
  const auto = 2.2 / (Math.max(-400, Math.min(400, ratingDiffWinner)) * 0.001 + 2.2);
  const m = 1 + mov * (raw * auto - 1);
  return Math.max(0.4, Math.min(1.8, m));
}

export class MapModelV2 {
  private overall = new Map<string, number>();
  private offset = new Map<string, number>();
  private count = new Map<string, number>();
  private plays: { at: number; team: string; map: string }[] = [];
  constructor(private p: MapModelV2Params = MAP_MODEL_V2_PARAMS) {}

  rating(team: string, map: string): number {
    const o = this.overall.get(team) ?? this.p.base;
    const key = team + "|" + map, n = this.count.get(key) ?? 0;
    return o + (this.offset.get(key) ?? 0) * (n / (n + this.p.shrink));
  }
  mapWin(a: string, b: string, map: string): number {
    return expected(this.rating(a, map), this.rating(b, map));
  }
  /** Maps a team has played in the comfort window, per map. */
  playCounts(team: string, at: number): Map<string, number> {
    const from = at - this.p.recentDays * 86400_000, out = new Map<string, number>();
    for (const x of this.plays) if (x.team === team && x.at >= from && x.at < at) out.set(x.map, (out.get(x.map) ?? 0) + 1);
    return out;
  }
  /** Active map pool as of `at`, from the share of recent maps (all teams). */
  activePool(at: number, fallback: readonly string[]): string[] {
    const from = at - this.p.recentDays * 86400_000, c = new Map<string, number>();
    let tot = 0;
    for (const x of this.plays) if (x.at >= from && x.at < at) { c.set(x.map, (c.get(x.map) ?? 0) + 1); tot++; }
    if (tot < 200) return [...fallback];
    const pool = [...c.entries()].filter(([, n]) => n / tot >= this.p.poolMinShare).sort((x, y) => y[1] - x[1]).map(([m]) => m);
    return pool.length >= 7 ? pool.slice(0, 7).sort() : [...fallback];
  }

  update(g: MapGameV2) {
    const e = this.mapWin(g.a, g.b, g.map), s = g.aWon ? 1 : 0, d = s - e;
    const ra = this.rating(g.a, g.map), rb = this.rating(g.b, g.map);
    const rw = g.aWon ? g.roundsA : g.roundsB, rl = g.aWon ? g.roundsB : g.roundsA;
    const mult = rw != null && rl != null ? marginMultiplier(rw, rl, g.aWon ? ra - rb : rb - ra, this.p.mov) : 1;
    for (const [t, sign] of [[g.a, 1], [g.b, -1]] as const) {
      this.overall.set(t, (this.overall.get(t) ?? this.p.base) + sign * this.p.k * mult * d);
      const key = t + "|" + g.map;
      this.offset.set(key, (this.offset.get(key) ?? 0) + sign * this.p.kMap * mult * d);
      this.count.set(key, (this.count.get(key) ?? 0) + 1);
      this.plays.push({ at: g.at, team: t, map: g.map });
    }
  }

  /** Probability of each ordered map list (picks in order, then decider). */
  vetoOutcomes(a: string, b: string, format: Format, at: number, pool: readonly string[]): { maps: string[]; p: number }[] {
    const ca = this.playCounts(a, at), cb = this.playCounts(b, at);
    const share = (c: Map<string, number>, m: string) => {
      const tot = pool.reduce((s, x) => s + (c.get(x) ?? 0), 0);
      return ((c.get(m) ?? 0) + this.p.smoothing) / (tot + this.p.smoothing * pool.length);
    };
    const pA = new Map(pool.map((m) => [m, this.mapWin(a, b, m)]));
    const U = { a: new Map<string, number>(), b: new Map<string, number>() };
    for (const m of pool) {
      const e = logit(pA.get(m)!);
      U.a.set(m, this.p.comfort * Math.log(share(ca, m)) + this.p.edge * e);
      U.b.set(m, this.p.comfort * Math.log(share(cb, m)) - this.p.edge * e);
    }
    const util = (team: "a" | "b", m: string) => U[team].get(m)!;
    const steps = vetoSteps(format, pool.length);
    const acc = new Map<string, number>();
    for (const first of ["a", "b"] as const) {
      const rec = (left: string[], i: number, picked: string[], prob: number) => {
        if (i === steps.length || left.length <= 1) {
          const maps = [...picked, ...(left.length === 1 && picked.length < mapsIn(format) ? left : [])].slice(0, mapsIn(format));
          const key = maps.join(">");
          acc.set(key, (acc.get(key) ?? 0) + prob * 0.5);
          return;
        }
        const step = steps[i]!;
        const team = step.by === "first" ? first : first === "a" ? "b" : "a";
        const sign = step.kind === "ban" ? -1 : 1;
        const us = left.map((m) => sign * util(team, m));
        const mx = Math.max(...us);
        const ws = us.map((u) => Math.exp(u - mx));
        const tot = ws.reduce((s, w) => s + w, 0);
        left.forEach((m, j) => {
          const pm = ws[j]! / tot;
          if (pm < 1e-6) return;
          rec(left.filter((x) => x !== m), i + 1, step.kind === "pick" ? [...picked, m] : picked, prob * pm);
        });
      };
      rec([...pool], 0, [], 1);
    }
    return [...acc.entries()].map(([k, p]) => ({ maps: k.split(">"), p }));
  }

  /** Full ordered score distribution for team a (first to need maps). */
  scoreDistribution(a: string, b: string, format: Format, at: number, pool: readonly string[]): ScoreLine[] {
    const need = format === "BO1" ? 1 : format === "BO3" ? 2 : 3;
    const out = new Map<string, number>();
    for (const v of this.vetoOutcomes(a, b, format, at, pool)) {
      const probs = v.maps.map((m) => this.mapWin(a, b, m));
      for (const s of orderedScores(probs, need)) out.set(s.a + "-" + s.b, (out.get(s.a + "-" + s.b) ?? 0) + v.p * s.p);
    }
    return [...out.entries()].map(([k, p]) => { const [x, y] = k.split("-").map(Number); return { a: x!, b: y!, p }; })
      .sort((x, y) => y.a - y.b - (x.a - x.b));
  }

  seriesWin(a: string, b: string, format: Format, at: number, pool: readonly string[]): number {
    const p = this.scoreDistribution(a, b, format, at, pool).filter((s) => s.a > s.b).reduce((t, s) => t + s.p, 0);
    return Math.min(0.99, Math.max(0.01, p));
  }

  /** Per-map probabilities for a known map list (veto published). */
  mapsWin(a: string, b: string, maps: readonly string[]): number[] {
    return maps.map((m) => this.mapWin(a, b, m));
  }
}

export function mapsIn(format: Format): number { return format === "BO1" ? 1 : format === "BO3" ? 3 : 5; }

/** CS2 veto order for a pool of n maps (standard 7). */
export function vetoSteps(format: Format, n = 7): { kind: "ban" | "pick"; by: "first" | "second" }[] {
  const seq: ("ban" | "pick")[] = format === "BO1" ? Array(n - 1).fill("ban")
    : format === "BO3" ? ["ban", "ban", "pick", "pick", ...Array(Math.max(0, n - 5)).fill("ban")]
    : ["ban", "ban", "pick", "pick", "pick", "pick", ...Array(Math.max(0, n - 7)).fill("ban")];
  return seq.map((kind, i) => ({ kind, by: i % 2 === 0 ? "first" : "second" }));
}

/** Ordered first-to-`need` score distribution from per-map probabilities in
 * play order (maps after the series is decided are not played). */
export function orderedScores(probs: readonly number[], need: number): ScoreLine[] {
  const out: ScoreLine[] = [];
  const rec = (i: number, a: number, b: number, p: number) => {
    if (a === need || b === need || i >= probs.length) { if (p > 0) out.push({ a, b, p }); return; }
    const q = probs[i]!;
    rec(i + 1, a + 1, b, p * q);
    rec(i + 1, a, b + 1, p * (1 - q));
  };
  rec(0, 0, 0, 1);
  const merged = new Map<string, ScoreLine>();
  for (const s of out) { const k = s.a + "-" + s.b; const m = merged.get(k); merged.set(k, m ? { ...m, p: m.p + s.p } : s); }
  return [...merged.values()];
}

/** Live: P(a wins the series) given the current map score and the remaining
 * maps' probabilities (unknown remaining maps use the pool average). */
export function liveSeriesWin(winsA: number, winsB: number, need: number, remaining: readonly number[]): number {
  if (winsA >= need) return 1;
  if (winsB >= need) return 0;
  let total = 0;
  const rec = (i: number, a: number, b: number, p: number) => {
    if (a >= need) { total += p; return; }
    if (b >= need || i >= remaining.length) return;
    const q = remaining[i]!;
    rec(i + 1, a + 1, b, p * q);
    rec(i + 1, a, b + 1, p * (1 - q));
  };
  rec(0, winsA, winsB, 1);
  return total;
}

/** Shadow challenger rows for map-v2 (same gates as map-v1: 24h embargo,
 * >= 6 maps per team in 120 days). Also returns the full score distribution
 * and per-map probabilities over the active pool for display. */
export type MapV2Target = { id: string; at: number; format: Format; keyA: string; keyB: string };
export type MapV2Row = { id: string; p: number; mapsA: number; mapsB: number; pool: string[]; mapProbs: Record<string, number>; scores: ScoreLine[] };
export const MAP_V2_MIN_MAPS = 6;
export const MAP_V2_EMBARGO_MS = 24 * 3600_000;
export const MAP_V2_FALLBACK_POOL = ["Ancient", "Anubis", "Cache", "Dust II", "Inferno", "Mirage", "Nuke"];

export function mapV2ShadowForecasts(games: readonly MapGameV2[], targets: readonly MapV2Target[], now: number,
  params: MapModelV2Params = MAP_MODEL_V2_PARAMS): MapV2Row[] {
  const cutoff = now - MAP_V2_EMBARGO_MS;
  const m = new MapModelV2(params);
  const recent = new Map<string, number>();
  const from = now - params.recentDays * 86400_000;
  for (const g of [...games].filter((x) => x.at < cutoff).sort((x, y) => x.at - y.at)) {
    m.update(g);
    if (g.at >= from) for (const t of [g.a, g.b]) recent.set(t, (recent.get(t) ?? 0) + 1);
  }
  const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
  return targets.flatMap((t) => {
    const mapsA = recent.get(t.keyA) ?? 0, mapsB = recent.get(t.keyB) ?? 0;
    if (mapsA < MAP_V2_MIN_MAPS || mapsB < MAP_V2_MIN_MAPS || t.keyA === t.keyB) return [];
    const at = Math.min(cutoff, t.at);
    const pool = m.activePool(at, MAP_V2_FALLBACK_POOL);
    const scores = m.scoreDistribution(t.keyA, t.keyB, t.format, at, pool).map((s) => ({ ...s, p: r6(s.p) }));
    const p = Math.min(0.99, Math.max(0.01, scores.filter((s) => s.a > s.b).reduce((x, s) => x + s.p, 0)));
    return [{ id: t.id, p: r6(p), mapsA, mapsB, pool, scores,
      mapProbs: Object.fromEntries(pool.map((mp) => [mp, r6(m.mapWin(t.keyA, t.keyB, mp))])) }];
  });
}
