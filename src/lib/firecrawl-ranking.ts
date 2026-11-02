/**
 * Validated Firecrawl ranking snapshots. Source values are distinct from
 * ValveSoftware's published VRS: the Valve VRS tab represents the HLTV-hosted
 * continuously updated ranking, and is explicitly attributed as such.
 */
export const RANKING_MONITOR_ID = "01a19c4f-40dd-71a0-a85e-beeae5b88b1c";
export type RankingKind = "hltv_world" | "valve_vrs";
export type RankedTeam = {
  name: string;
  position: number;
  points: number | null;
  movement: string | null;
  roster: string[] | null;
};
export type RankingSnapshot = {
  kind: RankingKind;
  publicationDate: string | null;
  sourceUrl: string;
  teams: RankedTeam[];
};
export type RankingMovement = {
  name: string;
  position: number;
  previousPosition: number | null;
  positionChange: number | null;
  points: number | null;
  previousPoints: number | null;
  pointsChange: number | null;
  newEntry: boolean;
};

const obj = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : null;

export function kindFromRankingUrl(value: unknown): RankingKind | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname !== "www.hltv.org" ||
        url.username || url.password || url.port) return null;
    const path = url.pathname.replace(/\/+$/, "");
    if (path === "/ranking/teams") return "hltv_world";
    if (path === "/valve-ranking/teams") return "valve_vrs";
  } catch { /* invalid URL */ }
  return null;
}

/** The extractor may report the dated HLTV URL after the monitored URL redirects. */
export function sourceBelongsToRanking(value:unknown,kind:RankingKind):boolean {
  if (typeof value!=="string") return false;
  try {
    const url=new URL(value);
    if (url.protocol!=="https:" || url.hostname!=="www.hltv.org" ||
        url.username || url.password || url.port) return false;
    const root=kind==="hltv_world"?"/ranking/teams":"/valve-ranking/teams";
    const path=url.pathname.replace(/\/+$/,"");
    return path===root || new RegExp("^"+root+"/\\d{4}/[a-z]+/\\d{1,2}$").test(path);
  }catch{return false;}
}

const categoryName: Record<RankingKind, string> = {
  hltv_world: "HLTV World",
  valve_vrs: "Valve VRS",
};
export const jobType: Record<RankingKind, string> = {
  hltv_world: "ranking_hltv_world",
  valve_vrs: "ranking_valve_vrs",
};

/**
 * Accept only complete enough, self-consistent pages. A failed scrape or
 * small accidental extraction must not silently erase previous rankings.
 */
export function parseRankingSnapshot(raw: unknown, source: unknown): RankingSnapshot | null {
  const kind = kindFromRankingUrl(source);
  const data = obj(raw);
  if (!kind || !data) return null;
  if (data.ranking_category !== categoryName[kind]) return null;
  if (!sourceBelongsToRanking(data.source_url,kind)) return null;
  if (!Array.isArray(data.teams) || data.teams.length < 10 || data.teams.length > 500) return null;
  const teams: RankedTeam[] = [];
  const positions = new Set<number>();
  const names = new Set<string>();
  for (const item of data.teams) {
    const t = obj(item);
    if (!t) return null;
    const name = typeof t.team_name === "string" ? t.team_name.trim() : "";
    const position = t.ranking_position;
    const points = t.ranking_points;
    if (!name || name.length > 110 || typeof position !== "number" ||
        !Number.isInteger(position) || position < 1 || position > 1000 ||
        (points !== null && points !== undefined &&
          (typeof points !== "number" || !Number.isInteger(points) || points < 0 || points > 1000000))) return null;
    const nameKey = name.toLocaleLowerCase();
    if (positions.has(position) || names.has(nameKey)) return null;
    positions.add(position);
    names.add(nameKey);
    const roster = Array.isArray(t.roster_players) &&
      t.roster_players.length > 0 && t.roster_players.length <= 10 &&
      t.roster_players.every(p => typeof p === "string" && p.trim().length > 0 && p.length <= 80)
        ? (t.roster_players as string[]).map(p => p.trim()) : null;
    const movement = typeof t.ranking_movement === "string" && t.ranking_movement.length <= 24
      ? t.ranking_movement : null;
    teams.push({name,position,points:typeof points === "number" ? points : null,movement,roster});
  }
  // Ranking order is important; never silently sort a partial or scrambled export.
  if (teams.some((team,i) => i > 0 && team.position <= teams[i-1]!.position)) return null;
  const date = typeof data.ranking_publication_date === "string" &&
    data.ranking_publication_date.length < 65 && data.ranking_publication_date.trim()
      ? data.ranking_publication_date.trim() : null;
  return {kind,publicationDate:date,sourceUrl:source as string,teams};
}

export function safelyReplacesPrevious(current: RankingSnapshot, previous: RankingSnapshot | null): boolean {
  if (!previous) return true;
  if (previous.kind !== current.kind) return false;
  // Coverage suddenly dropping is more likely an extraction problem than
  // 30% of the ranking disappearing. Reject, don't mark teams "removed".
  return current.teams.length >= Math.ceil(previous.teams.length * 0.8);
}

export function rankingMovements(
  current: RankingSnapshot, previous: RankingSnapshot | null,
): RankingMovement[] {
  if (!previous || current.kind !== previous.kind) return [];
  const earlier = new Map(previous.teams.map(t => [t.name.toLocaleLowerCase(),t]));
  return current.teams.flatMap(t => {
    const old = earlier.get(t.name.toLocaleLowerCase());
    const positionChange = old ? old.position - t.position : null;
    const pointsChange = old && old.points !== null && t.points !== null
      ? t.points - old.points : null;
    if (old && positionChange === 0 && (pointsChange === 0 || pointsChange === null)) return [];
    return [{
      name:t.name,position:t.position,previousPosition:old?.position ?? null,
      positionChange,points:t.points,previousPoints:old?.points ?? null,pointsChange,
      newEntry:!old,
    }];
  });
}
