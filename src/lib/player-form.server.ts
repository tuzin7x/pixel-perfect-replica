/**
 * Player form of one match from the official FACEIT Data API (fixed paths, server key only): the lineups the 7x already
 * observed (faceit_match_observations), each player's normal from his last 20 FACEIT maps (shared cache 12 h) and the
 * map lines FACEIT publishes after each map (2 min). Display only, in test (owner 2026-11-24).
 */
import { baselineOf, formOf, parseMatchStats, parsePlayerHistory, teamCollapses, type Baseline } from "./engine/player-form";

type Db = any;
const API = "https://open.faceit.com/data/v4";

async function faceit(path: string): Promise<unknown | null> {
  const key = process.env.FACEIT_API_KEY;
  if (!key) throw new Error("FACEIT_API_KEY ausente do servidor.");
  try {
    const r = await fetch(API + path, { headers: { Authorization: "Bearer " + key, Accept: "application/json" }, signal: AbortSignal.timeout(8_000) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

const ID_RE = /^[a-zA-Z0-9-]{8,100}$/;
type Roster = { id: string; nickname: string }[];
const roster = (v: unknown): Roster => (Array.isArray(v) ? v : []).filter((p: any) => typeof p?.id === "string" && ID_RE.test(p.id)).map((p: any) => ({ id: p.id, nickname: String(p.nickname ?? p.id).slice(0, 40) })).slice(0, 7);

async function baseline(playerId: string): Promise<Baseline | null> {
  const { sharedCached } = await import("./shared-cache.server");
  return sharedCached(`faceit-form-v1:${playerId}`, { ttlMs: 12 * 3_600_000, staleMs: 48 * 3_600_000 }, async () => {
    const raw = await faceit(`/players/${encodeURIComponent(playerId)}/games/cs2/stats?limit=20`);
    if (!raw) throw new Error("faceit_unavailable");
    return baselineOf(parsePlayerHistory(raw));
  }).catch(() => null);
}

export async function readPlayerForm(db: Db, matchId: string) {
  const { data: obs } = await db.from("faceit_match_observations").select("faceit_match_id,status,team1_name,team2_name,roster1,roster2,maps_picked,observed_at")
    .eq("match_id", matchId).order("observed_at", { ascending: false }).limit(1);
  const o = obs?.[0];
  if (!o || !/^[\w-]{8,100}$/.test(String(o.faceit_match_id ?? ""))) return { linked: false as const };
  const r1 = roster(o.roster1), r2 = roster(o.roster2);
  const bases = new Map<string, Baseline>();
  const all = [...r1, ...r2];
  for (let i = 0; i < all.length; i += 5) {
    const got = await Promise.all(all.slice(i, i + 5).map(async (p) => [p.id, await baseline(p.id)] as const));
    for (const [id, b] of got) if (b) bases.set(id, b);
  }
  const stats = await faceit(`/matches/${encodeURIComponent(o.faceit_match_id)}/stats`);
  const maps = stats ? parseMatchStats(stats) : [];
  const teamNames: [string, string] = [String(o.team1_name ?? "Time 1"), String(o.team2_name ?? "Time 2")];
  // FACEIT's per-map team order can differ from the lineup order: re-orient each player by roster membership.
  const inR1 = new Set(r1.map((p) => p.id));
  for (const m of maps) for (const p of m.players) p.team = inR1.has(p.id) ? 0 : 1;
  const view = (ps: Roster) => ps.map((p) => ({ ...p, base: bases.get(p.id) ?? null }));
  return {
    linked: true as const,
    faceitMatchId: String(o.faceit_match_id),
    sourceUrl: `https://www.faceit.com/en/cs2/room/${o.faceit_match_id}`,
    status: String(o.status ?? ""),
    teams: [{ name: teamNames[0], players: view(r1) }, { name: teamNames[1], players: view(r2) }],
    maps: maps.map((m) => ({ ...m, players: m.players.map((p) => ({ ...p, form: formOf(p, bases.get(p.id)) })) })),
    collapses: teamCollapses(maps, bases).map((c) => ({ ...c, teamName: teamNames[c.team] })),
    readAt: Date.now(),
  };
}
