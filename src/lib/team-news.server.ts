/**
 * News block of the match page (Analista Esportivo v1, 2026-11-10): the dated
 * interviews / articles / videos that Liquipedia tournament pages attribute to
 * the two teams of the fixture, read from `liquipedia_media_links` (filled by
 * the map collector from wikitext it already downloads; zero new requests).
 * It replaced the paid web search: NO external request is made here.
 * Admin-only plumbing read with the service role AFTER the caller is
 * authenticated; the answer is identical for every viewer. Display only:
 * never a model input, a pick, a tier or a gate.
 */
import { selectTeamNews, teamNewsState, teamNewsWindow, type TeamNews, type TeamNewsRow } from "@/lib/engine/team-news";
import { liquipediaAliasUsable, teamKey } from "@/lib/team-key";

type Db = any;
const COLS = "team_name,published_on,url,title,outlet,author,player,kind,language,page_title,source_url,fetched_at";
const nameOk = (n: unknown): n is string => typeof n === "string" && n.trim().length > 0 && n.length <= 80;

export type TeamNewsFixture = {
  team1Id: string; team2Id: string; team1Name: string; team2Name: string;
  team1Short?: string | null; team2Short?: string | null; kickoffMs: number;
};

/**
 * `keyOf` is the one Liquipedia identity (alias first, normalised name as
 * fallback: `loadLiquipediaKeyOf` / `dossierKeyOf`). The name list below only
 * narrows the indexed read; `selectTeamNews` decides with `keyOf`, so an item
 * of another team is never shown. Any read failure = explicit "error" state.
 */
export async function loadTeamNews(admin: Db, keyOf: (liquipediaName: string) => string, f: TeamNewsFixture, now = Date.now()): Promise<TeamNews> {
  const checkedAt = new Date(now).toISOString();
  try {
    const { from, to } = teamNewsWindow(f.kickoffMs);
    if (!from || !to) return teamNewsState("empty", f.kickoffMs, checkedAt);
    const key1 = teamKey(f.team1Name), key2 = teamKey(f.team2Name);
    const names = new Set<string>();
    for (const n of [f.team1Name, f.team2Name, f.team1Short, f.team2Short]) if (nameOk(n)) names.add(n.trim().toLowerCase());
    const { data: aliases, error: aliasError } = await admin.from("team_aliases").select("alias,team_id,method")
      .eq("source", "liquipedia").in("team_id", [f.team1Id, f.team2Id]).limit(200);
    if (aliasError) throw aliasError;
    // A women's roster name stored on the main roster ("mibr.fe" -> MIBR) is not this team: never read.
    for (const r of aliases ?? []) {
      if (nameOk(r?.alias) && liquipediaAliasUsable(r.alias, r.team_id === f.team1Id ? f.team1Name : f.team2Name, r.method)) names.add(r.alias);
    }
    // Team-template short names stored before they were resolved ("fnc" -> "fnatic").
    const canonOf = new Map<string, string>();
    const { data: shorts, error: shortError } = await admin.from("liquipedia_team_aliases").select("short_name,canonical_name")
      .in("canonical_name", [...names].slice(0, 100)).limit(300);
    if (shortError) throw shortError;
    for (const r of shorts ?? []) if (nameOk(r?.short_name) && nameOk(r?.canonical_name)) { names.add(r.short_name); canonOf.set(r.short_name, r.canonical_name); }
    const { data, error } = await admin.from("liquipedia_media_links").select(COLS)
      .in("team_name", [...names].slice(0, 150)).gte("published_on", from).lte("published_on", to)
      .order("published_on", { ascending: false }).limit(300);
    if (error) throw error;
    const identity = (n: string) => {
      const k = keyOf(n);
      if (k === key1 || k === key2) return k;
      const canonical = canonOf.get(n);
      return canonical ? keyOf(canonical) : k;
    };
    return selectTeamNews((data ?? []) as TeamNewsRow[], { team1: f.team1Name, team2: f.team2Name, key1, key2, keyOf: identity, kickoffMs: f.kickoffMs, checkedAt });
  } catch {
    return teamNewsState("error", f.kickoffMs, checkedAt);
  }
}
