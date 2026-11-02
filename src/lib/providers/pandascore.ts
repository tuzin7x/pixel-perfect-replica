import type { NormalizedMatch, NormalizedTeam } from "./types";
import { normalizeFormat, toUtcIso } from "./normalize";

type Dict = Record<string, unknown>;
const obj = (value: unknown): Dict | null =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Dict : null;
const str = (value: unknown): string | null =>
  typeof value === "string" && value.trim().length ? value.trim() : null;
const ident = (value: unknown): string | null =>
  typeof value === "number" || typeof value === "string" ? String(value) : null;

function teamFromApi(value: unknown, at: string): NormalizedTeam | null {
  const t = obj(value);
  const externalId = ident(t?.id);
  const teamName = str(t?.name);
  if (!externalId || !teamName) return null;
  return {
    sourceId: "pandascore",
    sourceUrl: "https://api.pandascore.co/csgo/teams/" + encodeURIComponent(externalId),
    fetchedAt: at,
    externalId,
    name: teamName,
    shortName: str(t?.acronym),
    country: str(t?.location),
    logoUrl: str(t?.image_url),
  };
}

/** Converts PandaScore fixtures only. No fabricated opponents, dates or odds. */
export function normalizePandascoreMatches(payload: unknown, fetchedAt: string): NormalizedMatch[] {
  if (!Array.isArray(payload)) throw new Error("PandaScore retornou uma lista inválida.");
  return payload.flatMap((value): NormalizedMatch[] => {
    const m = obj(value);
    const externalId = ident(m?.id);
    if (!m || !externalId) return [];
    const opponents = Array.isArray(m.opponents) ? m.opponents : [];
    const teams = opponents.map((x) => teamFromApi(obj(x)?.opponent, fetchedAt));
    // PandaScore: League (competition) > Serie (edition) > Tournament (group/stage).
    // A tournament named "Group A" is not the name of the competition.
    const tournament = obj(m.tournament);
    const league = obj(m.league);
    const serie = obj(m.serie);
    const tournamentId = ident(tournament?.id) || ident(serie?.id) || ident(league?.id);
    const leagueName = str(league?.name);
    const serieName = str(serie?.full_name) || str(serie?.name);
    const tournamentStage = str(tournament?.name);
    const stageLooksLikeStage = (name: string) =>
      /^(?:groups?(?:\\s+stage)?(?:\\s+[a-z0-9-]+)?|play[-\\s]?offs?|regular\\s+season|(?:quarter|semi)[-\\s]?finals?|finals?|swiss(?:\\s+stage)?|qualifiers?|(?:last|round)\\s+\\d+|stage\\s+\\d+)$/i.test(name);
    // Some series already include the full league name in full_name.
    const eventName = serieName && leagueName
      ? serieName.toLocaleLowerCase().includes(leagueName.toLocaleLowerCase())
        ? serieName : leagueName + " " + serieName
      : serieName || leagueName || (tournamentStage && !stageLooksLikeStage(tournamentStage) ? tournamentStage : null);
    const eventStage = str(m.stage) ||
      (tournamentStage && (stageLooksLikeStage(tournamentStage) || eventName !== tournamentStage)
        ? tournamentStage : null);
    const score = (team: NormalizedTeam | null): number | null => {
      if (!team || !Array.isArray(m.results)) return null;
      const result = m.results.find((r) => ident(obj(r)?.team_id) === team.externalId);
      const s = obj(result)?.score;
      return typeof s === "number" && Number.isFinite(s) ? s : null;
    };
    const team1 = teams[0] || null, team2 = teams[1] || null;
    const state = str(m.status);
    return [{
      sourceId: "pandascore",
      sourceUrl: "https://api.pandascore.co/csgo/matches/" + encodeURIComponent(externalId),
      fetchedAt,
      externalId,
      tournament: tournamentId && eventName
        ? { externalId: tournamentId, name: eventName, tier: null } : null,
      stage: eventStage,
      team1, team2,
      scheduledAt: toUtcIso(str(m.begin_at) || str(m.scheduled_at) || str(m.original_scheduled_at)),
      format: normalizeFormat(m.number_of_games as string | number | null),
      status: state === "running" ? "live" : state === "finished" ? "finished"
        : state === "cancelled" || state === "canceled" ? "cancelled"
        : state === "postponed" ? "postponed" : "upcoming",
      team1Score: score(team1), team2Score: score(team2),
      isLan: typeof m.is_lan === "boolean" ? m.is_lan : null,
    }];
  });
}
