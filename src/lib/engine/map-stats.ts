/**
 * Per-team map win rates from stored map results (Liquipedia, CC BY-SA 3.0).
 * Pure. Display/research only: no probability and no pick comes from here
 * until a chronological backtest shows a map feature improves the model.
 */
import { MAP_V2_FALLBACK_POOL } from "./map-model-v2";

export type MapResultRow ={ played_at: string | null; team1_name: string; team2_name: string; map_name: string; score1: number; score2: number };
export type TeamMapStat = { map: string; played: number; won: number; winrate: number; roundDiff: number };
export type TeamMapSummary = { team: string; sinceDays: number; mapsPlayed: number; series: number; maps: TeamMapStat[] };

export const MAP_STATS_DAYS = 90;
export const MAP_STATS_MIN_MAPS = 3;

/** Results for `key` (already normalised with the caller's teamKey) played in [asOf - days, asOf). */
export function teamMapStats(rows: readonly MapResultRow[], key: string, keyOf: (name: string) => string, asOf: number,
  days = MAP_STATS_DAYS, label = key): TeamMapSummary {
  const from = asOf - days * 86400_000;
  const by = new Map<string, TeamMapStat>(); const series = new Set<string>(); let mapsPlayed = 0;
  for (const r of rows) {
    const at = r.played_at ? Date.parse(r.played_at) : NaN;
    if (!Number.isFinite(at) || at < from || at >= asOf) continue;
    const side = keyOf(r.team1_name) === key ? 1 : keyOf(r.team2_name) === key ? 2 : 0;
    if (!side) continue;
    const mine = side === 1 ? r.score1 : r.score2, theirs = side === 1 ? r.score2 : r.score1;
    const s = by.get(r.map_name) ?? { map: r.map_name, played: 0, won: 0, winrate: 0, roundDiff: 0 };
    s.played++; if (mine > theirs) s.won++; s.roundDiff += mine - theirs;
    by.set(r.map_name, s); mapsPlayed++; series.add(`${r.played_at}|${r.team1_name}|${r.team2_name}`);
  }
  const maps = [...by.values()].map(s => ({ ...s, winrate: s.played ? s.won / s.played : 0 }))
    .sort((a, b) => b.played - a.played || b.winrate - a.winrate || a.map.localeCompare(b.map));
  return { team: label, sinceDays: days, mapsPlayed, series: series.size, maps };
}

/** Side-by-side rows for the maps either team played; `edge` > 0 favours team1. Thin samples flagged. */
export function compareMapPools(a: TeamMapSummary, b: TeamMapSummary) {
  const names = [...new Set([...a.maps, ...b.maps].map(m => m.map))];
  return names.map(map => {
    const x = a.maps.find(m => m.map === map) ?? null, y = b.maps.find(m => m.map === map) ?? null;
    const enough = (x?.played ?? 0) >= MAP_STATS_MIN_MAPS && (y?.played ?? 0) >= MAP_STATS_MIN_MAPS;
    return { map, team1: x, team2: y, enough, edge: enough ? x!.winrate - y!.winrate : null };
  }).sort((p, q) => ((q.team1?.played ?? 0) + (q.team2?.played ?? 0)) - ((p.team1?.played ?? 0) + (p.team2?.played ?? 0)));
}

export type VetoRow = { played_at: string | null; team_name: string; action: "pick" | "ban"; map_name: string; match_key: string };
export type VetoTendency = { series: number; picks: { map: string; n: number }[]; bans: { map: string; n: number }[] };
/** Most picked / banned maps of a team in the window before asOf (counts per series). */
export function vetoTendencies(rows: readonly VetoRow[], key: string, keyOf: (n: string) => string, asOf: number, days = MAP_STATS_DAYS): VetoTendency {
  const from = asOf - days * 86400_000;
  const picks = new Map<string, number>(), bans = new Map<string, number>(), series = new Set<string>();
  for (const r of rows) {
    const at = r.played_at ? Date.parse(r.played_at) : NaN;
    if (!Number.isFinite(at) || at < from || at >= asOf || keyOf(r.team_name) !== key) continue;
    series.add(r.match_key);
    const m = r.action === "pick" ? picks : bans;
    m.set(r.map_name, (m.get(r.map_name) ?? 0) + 1);
  }
  const top = (m: Map<string, number>) => [...m].map(([map, n]) => ({ map, n })).sort((a, b) => b.n - a.n || a.map.localeCompare(b.map)).slice(0, 3);
  return { series: series.size, picks: top(picks), bans: top(bans) };
}

/** Display only (analyst review 2026-11-09): with no real veto rows, a frequency
 * TENDENCY per team. Never a real veto, never a model input, never a pick/gate. */
export const PROBABLE_VETO_MIN_MAPS = 8;
/** Map pool when the window has too few maps (same list as the map-v2 shadow). */
export const ACTIVE_POOL_FALLBACK: readonly string[] = MAP_V2_FALLBACK_POOL;
export type ActivePool = { maps: string[]; source: "dados" | "padrão"; totalMaps: number };
/** Active pool as of `asOf`: maps with >= 3% of ALL maps played in the window,
 * top 7 (same rule as `MapModelV2.activePool`); < 200 maps or < 7 maps = fallback. */
export function activeMapPool(rows: readonly MapResultRow[], asOf: number, days = MAP_STATS_DAYS,
  fallback: readonly string[] = ACTIVE_POOL_FALLBACK): ActivePool {
  const from = asOf - days * 86400_000, c = new Map<string, number>();
  let tot = 0;
  for (const r of rows) {
    const at = r.played_at ? Date.parse(r.played_at) : NaN;
    if (!Number.isFinite(at) || at < from || at >= asOf || !r.map_name) continue;
    c.set(r.map_name, (c.get(r.map_name) ?? 0) + 1); tot++;
  }
  const pool = [...c].filter(([, n]) => n / Math.max(1, tot) >= 0.03)
    .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).map(([m]) => m);
  if (tot < 200 || pool.length < 7) return { maps: [...fallback].sort(), source: "padrão", totalMaps: tot };
  return { maps: pool.slice(0, 7).sort(), source: "dados", totalMaps: tot };
}

export type ProbableVeto = {
  team: string; eligible: boolean; mapsPlayed: number; sinceDays: number; from: string; to: string;
  /** Active-pool maps with 0 games in the window ("provável ban, inferido por frequência"). */
  likelyBans: string[];
  /** The 2 most played active-pool maps ("provável escolha"). */
  likelyPicks: { map: string; n: number }[];
  pool: string[]; poolSource: ActivePool["source"];
};
/** Probable bans/picks by map frequency for a team with >= 8 maps in the
 * window; below that `eligible: false` with empty lists (no tendency shown). */
export function probableVeto(s: TeamMapSummary, pool: ActivePool, asOf: number): ProbableVeto {
  const base = { team: s.team, mapsPlayed: s.mapsPlayed, sinceDays: s.sinceDays,
    from: new Date(asOf - s.sinceDays * 86400_000).toISOString(), to: new Date(asOf).toISOString(),
    pool: pool.maps, poolSource: pool.source };
  if (s.mapsPlayed < PROBABLE_VETO_MIN_MAPS) return { ...base, eligible: false, likelyBans: [], likelyPicks: [] };
  const played = new Map(s.maps.map((m) => [m.map, m.played]));
  return { ...base, eligible: true,
    likelyBans: pool.maps.filter((m) => !(played.get(m) ?? 0)),
    likelyPicks: pool.maps.filter((m) => (played.get(m) ?? 0) > 0).map((map) => ({ map, n: played.get(map)! }))
      .sort((a, b) => b.n - a.n || a.map.localeCompare(b.map)).slice(0, 2) };
}
