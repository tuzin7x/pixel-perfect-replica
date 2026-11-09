/**
 * Per-isolate memos for the heavy, repeated reads of `computePregameInsights`
 * (DB incident 2026-11-09). Every value here feeds DISPLAY/COVERAGE only (map
 * counts, coverage text, strength-of-schedule rank, player-stat row count):
 * none of them chooses a side, a tier, a gate or a probability. All of them are
 * identical for every caller (signed-in-readable tables with `USING (true)`,
 * or a service-role count), so sharing them across viewers exposes nothing.
 * Staleness is bounded by the TTLs below (new Liquipedia maps appear in the
 * dossier at most ~12 min later).
 */
import { MAP_STATS_DAYS, type MapResultRow, type VetoRow } from "@/lib/engine/map-stats";
import { liquipediaTeamKey, teamKey } from "@/lib/team-key";
import { pageById } from "@/lib/id-pages";
import { workerMemo } from "@/lib/worker-memo";

type Db = any;
const DAY = 86400_000;
export const DOSSIER_MEMO_TTL_MS = 12 * 60_000;
/** Margin before the 90-day window: live fixtures can be hours past kickoff. */
export const MAP_WINDOW_MARGIN_DAYS = 3;
/** Read cap of the memo window; a capped read is never served (fallback = direct read). */
export const MAP_WINDOW_MAX_ROWS = 40_000;
/** The original dossier read kept at most the 20 000 most recent maps. */
export const DOSSIER_MAP_CAP = 20_000;

export type MapWindowRow = { t1: string; t2: string; at: number; played_at?: string; map_name?: string; score1?: number; score2?: number };
export type MapWindow = {
  /** Lower bound (ms) actually read: rows with played_at >= fromMs. */
  fromMs: number;
  /** True when the read hit MAP_WINDOW_MAX_ROWS (then the memo is not used). */
  truncated: boolean;
  rows: MapWindowRow[];
};

const MAP_COLS = "id,team1_name,team2_name,played_at,map_name,score1,score2";
const toWindowRows = (raw: any[]): MapWindowRow[] => raw.flatMap((r: any) => {
  const at = r.played_at ? Date.parse(r.played_at) : NaN;
  return Number.isFinite(at) ? [{ t1: String(r.team1_name), t2: String(r.team2_name), at, played_at: String(r.played_at),
    map_name: r.map_name, score1: r.score1, score2: r.score2 }] : [];
});

const mapWindowMemo = workerMemo<MapWindow>(DOSSIER_MEMO_TTL_MS);

async function loadMapWindow(db: Db): Promise<MapWindow> {
  const fromMs = Date.now() - (MAP_STATS_DAYS + MAP_WINDOW_MARGIN_DAYS) * DAY;
  const raw = await pageById(() => db.from("liquipedia_map_results").select(MAP_COLS)
    .gte("played_at", new Date(fromMs).toISOString()), { max: MAP_WINDOW_MAX_ROWS });
  return { fromMs, truncated: raw.length >= MAP_WINDOW_MAX_ROWS, rows: toWindowRows(raw) };
}

/**
 * Pure: the rows the old dossier query returned (played_at in [fromMs, toMs),
 * most recent first, at most `cap`), or null when the memo window cannot
 * answer exactly (it starts after `fromMs` or was truncated).
 */
export function mapRowsInWindow(w: MapWindow, fromMs: number, toMs: number, cap = DOSSIER_MAP_CAP): MapWindowRow[] | null {
  if (w.truncated || fromMs < w.fromMs) return null;
  const out = w.rows.filter((r) => r.at >= fromMs && r.at < toMs);
  out.sort((a, b) => b.at - a.at);
  return out.length > cap ? out.slice(0, cap) : out;
}

/**
 * Liquipedia map rows for the dossier, keys resolved with `keyOf`. Served from
 * the per-isolate window when it covers the request; otherwise the original
 * direct read (now paged by id instead of OFFSET).
 */
export async function dossierMapRows(db: Db, fromMs: number, toMs: number, keyOf: (name: string) => string): Promise<{ a: string; b: string; at: number }[]> {
  return (await windowRows(db, fromMs, toMs)).map((r) => ({ a: keyOf(r.t1), b: keyOf(r.t2), at: r.at }));
}

/** Rows in [fromMs, toMs), most recent first, cap 20 000: memo when it covers the request, else a direct read. */
async function windowRows(db: Db, fromMs: number, toMs: number): Promise<MapWindowRow[]> {
  let rows: MapWindowRow[] | null = null;
  try { rows = mapRowsInWindow(await mapWindowMemo.get(() => loadMapWindow(db)), fromMs, toMs); } catch { rows = null; }
  if (rows) return rows;
  const raw = await pageById(() => db.from("liquipedia_map_results").select(MAP_COLS)
    .gte("played_at", new Date(fromMs).toISOString()).lt("played_at", new Date(toMs).toISOString()), { max: 40_000 });
  return toWindowRows(raw).sort((a, b) => b.at - a.at).slice(0, DOSSIER_MAP_CAP);
}

/**
 * Match page map card (`getMatchMapStats`, display only): same rows as its old
 * query (played_at in [asOf - 90 d, asOf), most recent first, cap 20 000),
 * served from the shared window. It read ~5 OFFSET pages of EVERY team's maps
 * on each match page view (pg_stat_statements 2026-11-09: 1,8 k x 132 ms).
 */
export async function matchPageMapRows(db: Db, fromMs: number, toMs: number): Promise<MapResultRow[]> {
  return (await windowRows(db, fromMs, toMs)).map((r) => ({ played_at: r.played_at ?? null, team1_name: r.t1, team2_name: r.t2,
    map_name: String(r.map_name ?? ""), score1: Number(r.score1), score2: Number(r.score2) }));
}

type VetoWindow = { fromMs: number; truncated: boolean; rows: VetoRow[] };
const vetoMemo = workerMemo<VetoWindow>(DOSSIER_MEMO_TTL_MS);
const VETO_COLS = "id,played_at,team_name,action,map_name,match_key";
const toVeto = (r: any): VetoRow => ({ played_at: r.played_at, team_name: r.team_name, action: r.action, map_name: r.map_name, match_key: r.match_key });
const vetoDesc = (a: VetoRow, b: VetoRow) => Date.parse(b.played_at ?? "") - Date.parse(a.played_at ?? "");

/** Veto rows of the same card ([fromMs, toMs), cap 20 000), same memo rules. Failure = [] (optional context, as before). */
export async function matchPageVetoRows(db: Db, fromMs: number, toMs: number): Promise<VetoRow[]> {
  try {
    const w = await vetoMemo.get(async () => {
      const from = Date.now() - (MAP_STATS_DAYS + MAP_WINDOW_MARGIN_DAYS) * DAY;
      const raw = await pageById(() => db.from("liquipedia_map_vetoes").select(VETO_COLS)
        .gte("played_at", new Date(from).toISOString()), { max: MAP_WINDOW_MAX_ROWS });
      return { fromMs: from, truncated: raw.length >= MAP_WINDOW_MAX_ROWS, rows: raw.map(toVeto) };
    });
    if (!w.truncated && fromMs >= w.fromMs)
      return w.rows.filter((r) => { const t = Date.parse(r.played_at ?? ""); return t >= fromMs && t < toMs; })
        .sort(vetoDesc).slice(0, DOSSIER_MAP_CAP);
    const raw = await pageById(() => db.from("liquipedia_map_vetoes").select(VETO_COLS)
      .gte("played_at", new Date(fromMs).toISOString()).lt("played_at", new Date(toMs).toISOString()), { max: 40_000 });
    return raw.map(toVeto).sort(vetoDesc).slice(0, DOSSIER_MAP_CAP);
  } catch { return []; }
}

const aliasMemo = workerMemo<Map<string, string>>(DOSSIER_MEMO_TTL_MS);

/**
 * Same mapping as `loadLiquipediaKeyOf` (alias first, normalised name
 * fallback), with the alias table memoised per isolate. A failed read is not
 * cached and falls back to the plain normalised name, like the original.
 * Display path only: the shadow models and the ML dataset keep reading fresh.
 */
export async function dossierKeyOf(db: Db): Promise<(name: string) => string> {
  try {
    const map = await aliasMemo.get(async () => {
      const { data, error } = await db.from("team_aliases").select("alias,team:teams(name)").eq("source", "liquipedia").limit(20_000);
      if (error) throw error;
      return new Map<string, string>((data ?? []).filter((r: any) => r.team?.name).map((r: any) => [r.alias, teamKey(r.team.name)]));
    });
    return (name: string) => map.get(name) ?? liquipediaTeamKey(name);
  } catch { return liquipediaTeamKey; }
}

const playerRowsMemo = workerMemo<number>(15 * 60_000);

/** Row count of the admin-only `player_statistics` (coverage text only). Failure = 0, not cached. */
export async function dossierPlayerRows(admin: Db): Promise<number> {
  try {
    return await playerRowsMemo.get(async () => {
      const { count, error } = await admin.from("player_statistics").select("id", { count: "exact", head: true });
      if (error || count === null || count === undefined) throw error ?? new Error("sem contagem");
      return count;
    });
  } catch { return 0; }
}

const TEAM_NAME_TTL_MS = 15 * 60_000;
const TEAM_NAME_MAX = 10_000;
const teamNameCache = new Map<string, { name: string; at: number }>();

/** id -> team name (strength-of-schedule rank in the coverage matrix only).
 * Only ids missing or older than 15 min are read; ids absent in the DB stay absent. */
export async function dossierTeamNames(db: Db, ids: readonly string[], wallNow = Date.now()): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const missing: string[] = [];
  for (const id of ids) {
    const c = teamNameCache.get(id);
    if (c && c.at <= wallNow && wallNow - c.at < TEAM_NAME_TTL_MS) out.set(id, c.name);
    else missing.push(id);
  }
  if (teamNameCache.size + missing.length > TEAM_NAME_MAX) teamNameCache.clear();
  for (let i = 0; i < missing.length; i += 150) {
    const { data } = await db.from("teams").select("id,name").in("id", missing.slice(i, i + 150));
    for (const t of data ?? []) {
      out.set(t.id, t.name);
      teamNameCache.set(t.id, { name: t.name, at: wallNow });
    }
  }
  return out;
}

/** Test seam. */
export function resetDossierMemos(): void {
  mapWindowMemo.reset(); vetoMemo.reset(); aliasMemo.reset(); playerRowsMemo.reset(); teamNameCache.clear();
}
