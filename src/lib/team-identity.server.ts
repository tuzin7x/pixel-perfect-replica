/**
 * Fills `team_aliases` (migration 0037) for Liquipedia team names, using the
 * pure rules in engine/team-identity.ts, and exposes a key function that maps
 * an external name to OUR team's key so every consumer (map stats, ML) agrees.
 */
import { coMatchProposals, nameKeyProposals, type ExtSeries, type LocalFixture } from "@/lib/engine/team-identity";
import { liquipediaAliasKeys, liquipediaAliasUsable, liquipediaTeamKey, teamKey, teamKeyNoDotSuffix } from "@/lib/team-key";

type Db = any;
const DAY = 86400_000;

async function pageAll(q: () => any, max = 40_000): Promise<any[]> {
  const out: any[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await q().range(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export async function resolveTeamAliases(db: Db, now = Date.now()): Promise<{ nameKey: number; coMatch: number; unresolved: number }> {
  const since = new Date(now - 200 * DAY).toISOString();
  const [rows, aliasRows, teams, fixtures] = await Promise.all([
    pageAll(() => db.from("liquipedia_map_results").select("played_at,team1_name,team2_name,match_key,page_title").gte("played_at", since).order("id")),
    pageAll(() => db.from("team_aliases").select("alias,team_id,method").eq("source", "liquipedia").order("id")),
    pageAll(() => db.from("teams").select("id,name,short_name").order("id"), 60_000),
    pageAll(() => db.from("matches").select("scheduled_at,team1_id,team2_id").gte("scheduled_at", since)
      .not("team1_id", "is", null).not("team2_id", "is", null).order("id"), 60_000),
  ]);
  // A women's roster name ("mibr.fe") stored on a team that is not one (old name rule) is not
  // an identity: it is ignored here too, so it neither seeds a co-match nor blocks the right link.
  const nameOf = new Map<string, string>(teams.map((t: any) => [t.id, typeof t.name === "string" ? t.name : ""]));
  const usable = (alias: string, teamId: string, method?: string | null) => liquipediaAliasUsable(alias, nameOf.get(teamId) ?? "", method);
  const known = new Map<string, string>(aliasRows.filter((r: any) => usable(r.alias, r.team_id, r.method)).map((r: any) => [r.alias, r.team_id]));
  const names = [...new Set(rows.flatMap((r: any) => [r.team1_name, r.team2_name]))].filter((n): n is string => typeof n === "string" && !!n);
  const fresh = names.filter((n) => !known.has(n));
  // Full name first, and our names also keyed without the dot suffix Liquipedia keys drop
  // (2026-11-10: "dnk" was ambiguous with two short names, "kuusamo" never met "KUUSAMO.gg").
  // Still exactly one team, or no link.
  const p1 = nameKeyProposals(fresh, teams, liquipediaTeamKey, teamKey, { fullNameFirst: true, localNameAlsoBy: teamKeyNoDotSuffix })
    .filter((p) => usable(p.alias, p.teamId, p.method));
  for (const p of p1) known.set(p.alias, p.teamId);
  const series: ExtSeries[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const k = r.page_title + "|" + r.match_key; if (seen.has(k) || !r.played_at) continue; seen.add(k);
    series.push({ at: Date.parse(r.played_at), a: r.team1_name, b: r.team2_name });
  }
  const fx: LocalFixture[] = fixtures.filter((f: any) => f.scheduled_at).map((f: any) => ({ at: Date.parse(f.scheduled_at), t1: f.team1_id, t2: f.team2_id }));
  const p2 = coMatchProposals(series, fx, known).filter((p) => usable(p.alias, p.teamId, p.method));
  const ins = [...p1, ...p2].map((p) => ({ source: "liquipedia", alias: p.alias, team_id: p.teamId, method: p.method, evidence: p.evidence }));
  for (let i = 0; i < ins.length; i += 200) {
    const { error } = await db.from("team_aliases").upsert(ins.slice(i, i + 200), { onConflict: "source,alias", ignoreDuplicates: true });
    if (error) throw error;
  }
  return { nameKey: p1.length, coMatch: p2.length, unresolved: names.length - known.size - p2.length };
}

/** keyOf(liquipediaName) -> our team key (alias first, normalised name fallback). */
export async function loadLiquipediaKeyOf(db: Db): Promise<(name: string) => string> {
  try {
    const { data, error } = await db.from("team_aliases").select("alias,method,team:teams(name)").eq("source", "liquipedia").limit(20_000);
    if (error) return liquipediaTeamKey;
    const map = liquipediaAliasKeys(data);
    return (name: string) => map.get(name) ?? liquipediaTeamKey(name);
  } catch { return liquipediaTeamKey; }
}
