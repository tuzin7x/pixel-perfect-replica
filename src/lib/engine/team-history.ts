/**
 * Opponent-aware recent series for one team. Pure and deterministic.
 * Only finished series with a decisive, recorded score that started strictly
 * BEFORE the analysed fixture are used, so no future result leaks pre-game.
 */
export interface HistorySeriesInput {
  id: string;
  scheduled_at: string | null;
  team1_id: string | null;
  team2_id: string | null;
  team1_score: number | null;
  team2_score: number | null;
  status?: string | null;
  format?: string | null;
  team1?: { name: string; logo_url?: string | null } | null;
  team2?: { name: string; logo_url?: string | null } | null;
  tournament?: { name: string } | null;
}

export interface TeamSeriesItem {
  id: string;
  scheduledAt: string;
  opponentId: string | null;
  opponentName: string | null;
  opponentLogo: string | null;
  result: "W" | "L";
  scoreFor: number;
  scoreAgainst: number;
  format: string | null;
  tournament: string | null;
}

/**
 * Cutoff for "what was known before this match". A finished/cancelled match
 * without an official kickoff has no verifiable anchor, so it gets NO history
 * (never "everything up to today", which leaks later results).
 */
export function historyAnchor(
  status: string | null | undefined,
  scheduledAt: string | null | undefined,
  nowIso: string,
): string | null {
  if (scheduledAt && Number.isFinite(Date.parse(scheduledAt))) return scheduledAt;
  return status === "upcoming" || status === "postponed" || status === "live" ? nowIso : null;
}

export function teamSeriesHistory(
  games: readonly HistorySeriesInput[],
  teamId: string | null | undefined,
  before: string | null | undefined,
  limit = 10,
): TeamSeriesItem[] {
  if (!teamId) return [];
  const cutoff = before ? Date.parse(before) : Number.POSITIVE_INFINITY;
  const seen = new Set<string>();
  const out: TeamSeriesItem[] = [];
  for (const g of games) {
    if (g.status && g.status !== "finished") continue;
    if (!g.scheduled_at) continue;
    const at = Date.parse(g.scheduled_at);
    if (!Number.isFinite(at) || !(at < cutoff)) continue;
    const s1 = g.team1_score, s2 = g.team2_score;
    if (s1 == null || s2 == null || !Number.isInteger(s1) || !Number.isInteger(s2) || s1 === s2) continue;
    const isTeam1 = g.team1_id === teamId;
    const isTeam2 = g.team2_id === teamId;
    if (isTeam1 === isTeam2) continue; // not involved, or malformed self-match
    if (seen.has(g.id)) continue;
    seen.add(g.id);
    const scoreFor = isTeam1 ? s1 : s2;
    const scoreAgainst = isTeam1 ? s2 : s1;
    const opp = isTeam1 ? g.team2 : g.team1;
    out.push({
      id: g.id, scheduledAt: g.scheduled_at,
      opponentId: isTeam1 ? g.team2_id : g.team1_id,
      opponentName: opp?.name ?? null,
      opponentLogo: opp?.logo_url ?? null,
      result: scoreFor > scoreAgainst ? "W" : "L",
      scoreFor, scoreAgainst,
      format: g.format ?? null,
      tournament: g.tournament?.name ?? null,
    });
  }
  return out
    .sort((a, b) => Date.parse(b.scheduledAt) - Date.parse(a.scheduledAt) || a.id.localeCompare(b.id))
    .slice(0, limit);
}

/** Summary line such as "3V · 2D". */
export function recordOf(items: readonly TeamSeriesItem[]): { wins: number; losses: number } {
  const wins = items.filter((i) => i.result === "W").length;
  return { wins, losses: items.length - wins };
}

/** Same rule as the pre-game engine: decisive finished series strictly
 * before `before - embargoMs` (24h default), from team1's perspective. The
 * same fixture seen twice (DB row + provider context, within 2h) counts once. */
export const H2H_EMBARGO_MS = 24 * 3600_000;
export function headToHeadSeries(
  games: readonly HistorySeriesInput[],
  team1Id: string | null | undefined,
  team2Id: string | null | undefined,
  before: string | null | undefined,
  embargoMs = H2H_EMBARGO_MS,
): { items: TeamSeriesItem[]; total: number; team1Wins: number; team2Wins: number } {
  if (!team1Id || !team2Id || team1Id === team2Id) return { items: [], total: 0, team1Wins: 0, team2Wins: 0 };
  const cutoff = before && Number.isFinite(Date.parse(before))
    ? new Date(Date.parse(before) - embargoMs).toISOString() : before;
  const raw = teamSeriesHistory(games, team1Id, cutoff, 1000).filter((i) => i.opponentId === team2Id);
  const items: TeamSeriesItem[] = [];
  for (const i of raw) {
    const dup = items.some((k) => Math.abs(Date.parse(k.scheduledAt) - Date.parse(i.scheduledAt)) < 2 * 3600_000);
    if (!dup) items.push(i);
  }
  const team1Wins = items.filter((i) => i.result === "W").length;
  return { items, total: items.length, team1Wins, team2Wins: items.length - team1Wins };
}
