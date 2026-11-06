/**
 * Map-level model (research v1, pure). Walk-forward over map results:
 *  - an overall Elo per team plus a per-map offset, each updated on every map;
 *    the effective map rating is overall + offset × n/(n + MAP_SHRINK), so thin
 *    map samples lean on the team's overall strength;
 *  - an approximate veto: the chance each map is played in A vs B is
 *    proportional to how often each team has played it recently (smoothed),
 *    i.e. maps a team avoids are treated as likely bans;
 *  - series probability by exact combinatorics over ordered map draws without
 *    replacement (BO1: 1 map, BO3: 3 maps / first to 2, BO5: 5 maps / first to 3).
 * Only results strictly before the forecast time are used. Odds never enter.
 */
export const MAP_MODEL_VERSION = "map-v1";
export type MapGame = { at: number; a: string; b: string; map: string; aWon: boolean };
export type MapModelParams = { k: number; kMap: number; shrink: number; recentDays: number; smoothing: number; base: number };
export const MAP_MODEL_PARAMS: MapModelParams = { k: 20, kMap: 16, shrink: 8, recentDays: 120, smoothing: 1, base: 1500 };

const expected = (ra: number, rb: number) => 1 / (1 + Math.pow(10, (rb - ra) / 400));

export class MapModel {
  private overall = new Map<string, number>();
  private offset = new Map<string, number>();
  private count = new Map<string, number>();
  private plays: { at: number; team: string; map: string }[] = [];
  constructor(private p: MapModelParams = MAP_MODEL_PARAMS) {}

  rating(team: string, map: string): number {
    const o = this.overall.get(team) ?? this.p.base;
    const key = team + "|" + map, n = this.count.get(key) ?? 0;
    return o + (this.offset.get(key) ?? 0) * (n / (n + this.p.shrink));
  }

  /** P(a wins one map) */
  mapWin(a: string, b: string, map: string): number {
    return expected(this.rating(a, map), this.rating(b, map));
  }

  update(g: MapGame) {
    const e = this.mapWin(g.a, g.b, g.map), s = g.aWon ? 1 : 0, d = s - e;
    for (const [t, sign] of [[g.a, 1], [g.b, -1]] as const) {
      this.overall.set(t, (this.overall.get(t) ?? this.p.base) + sign * this.p.k * d);
      const key = t + "|" + g.map;
      this.offset.set(key, (this.offset.get(key) ?? 0) + sign * this.p.kMap * d);
      this.count.set(key, (this.count.get(key) ?? 0) + 1);
      this.plays.push({ at: g.at, team: t, map: g.map });
    }
  }

  /** Probability each map is played in a series between a and b at `at`. */
  mapPool(a: string, b: string, at: number, pool: readonly string[]): Map<string, number> {
    const from = at - this.p.recentDays * 86400_000;
    const fa = new Map<string, number>(), fb = new Map<string, number>();
    for (const x of this.plays) {
      if (x.at < from || x.at >= at) continue;
      if (x.team === a) fa.set(x.map, (fa.get(x.map) ?? 0) + 1);
      else if (x.team === b) fb.set(x.map, (fb.get(x.map) ?? 0) + 1);
    }
    const w = pool.map((m) => (fa.get(m) ?? 0) + (fb.get(m) ?? 0) + this.p.smoothing);
    const tot = w.reduce((s, v) => s + v, 0) || 1;
    return new Map(pool.map((m, i) => [m, w[i]! / tot]));
  }

  /** P(a wins the series), exact over ordered draws without replacement. */
  seriesWin(a: string, b: string, format: "BO1" | "BO3" | "BO5", at: number, pool: readonly string[]): number {
    const n = format === "BO1" ? 1 : format === "BO3" ? 3 : 5, need = Math.floor(n / 2) + 1;
    const weights = this.mapPool(a, b, at, pool);
    const maps = pool.filter((m) => (weights.get(m) ?? 0) > 0);
    let total = 0;
    const rec = (left: string[], depth: number, pathP: number, probs: number[]) => {
      if (depth === n || left.length === 0) {
        total += pathP * winAtLeast(probs, need);
        return;
      }
      const ws = left.reduce((s, m) => s + (weights.get(m) ?? 0), 0);
      for (const m of left) {
        const pm = (weights.get(m) ?? 0) / ws;
        if (pm <= 0) continue;
        rec(left.filter((x) => x !== m), depth + 1, pathP * pm, [...probs, this.mapWin(a, b, m)]);
      }
    };
    rec(maps, 0, 1, []);
    return Math.min(0.99, Math.max(0.01, total));
  }
}

/** P(at least `need` wins) from independent per-map probabilities (DP). */
export function winAtLeast(probs: readonly number[], need: number): number {
  let dp = [1];
  for (const p of probs) {
    const nx = new Array(dp.length + 1).fill(0);
    dp.forEach((v, k) => { nx[k] += v * (1 - p); nx[k + 1] += v * p; });
    dp = nx;
  }
  return dp.slice(need).reduce((s, v) => s + v, 0);
}

/** Map-model shadow challenger: predeclared params, 24h result embargo,
 * recorded from T-24h, only when both teams have >= MAP_SHADOW_MIN_MAPS maps
 * in the last 120 days. Research only: never a pick, never the WinRate. */
export const SHADOW_MAP = `${MAP_MODEL_VERSION}/k20-km16-s8`;
export const MAP_SHADOW_MIN_MAPS = 6;
export const MAP_SHADOW_EMBARGO_MS = 24 * 3600_000;
export const MAP_SHADOW_POOL = ["Ancient", "Anubis", "Cache", "Dust II", "Inferno", "Mirage", "Nuke"] as const;

export type MapShadowTarget = { id: string; at: number; format: "BO1" | "BO3" | "BO5"; keyA: string; keyB: string };
export type MapShadowRow = { id: string; p: number; mapsA: number; mapsB: number; pool: Record<string, number> };

export function mapShadowForecasts(games: readonly MapGame[], targets: readonly MapShadowTarget[], now: number,
  params: MapModelParams = MAP_MODEL_PARAMS): MapShadowRow[] {
  const cutoff = now - MAP_SHADOW_EMBARGO_MS;
  const m = new MapModel(params);
  const recent = new Map<string, number>();
  const from = now - params.recentDays * 86400_000;
  for (const g of [...games].filter((x) => x.at < cutoff).sort((x, y) => x.at - y.at)) {
    m.update(g);
    if (g.at >= from) for (const t of [g.a, g.b]) recent.set(t, (recent.get(t) ?? 0) + 1);
  }
  return targets.flatMap((t) => {
    const mapsA = recent.get(t.keyA) ?? 0, mapsB = recent.get(t.keyB) ?? 0;
    if (mapsA < MAP_SHADOW_MIN_MAPS || mapsB < MAP_SHADOW_MIN_MAPS || t.keyA === t.keyB) return [];
    const p = m.seriesWin(t.keyA, t.keyB, t.format, Math.min(now, t.at), MAP_SHADOW_POOL);
    return [{ id: t.id, p: Math.round(p * 1e6) / 1e6, mapsA, mapsB, pool: Object.fromEntries(m.mapPool(t.keyA, t.keyB, Math.min(now, t.at), MAP_SHADOW_POOL)) }];
  });
}
