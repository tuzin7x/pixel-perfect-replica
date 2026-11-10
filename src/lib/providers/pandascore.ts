import type { NormalizedMatch, NormalizedTeam } from "./types";
import { normalizeFormat, toUtcIso } from "./normalize";
import { pandaTournamentIdentity } from "./tournament-name";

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

/** LAN / online from the official `type` of the PandaScore tournament object
 * embedded in every match ("Location type for a tournament": `offline`,
 * `online`, `online/offline` or null; REST API 2.58.0). Matches have no
 * `is_lan` field, which the adapter read until 2026-11-09 (always null).
 * `online/offline` (hybrid) and anything else stay null: a boolean cannot
 * hold it, and readers then fall back to the Liquipedia infobox. */
export function pandaIsLan(type: unknown): boolean | null {
  return type === "offline" ? true : type === "online" ? false : null;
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
    const identity = pandaTournamentIdentity(m);
    // Preserve the PandaScore tournament ID even if parent metadata is missing.
    // The backfill job resolves these generic stage labels using the real ID.
    const eventName = identity.title ?? str(tournament?.name);
    const eventStage = identity.stage;
    // PandaScore tier letter (s/a/b/c/d) of the tournament, falling back to the
    // serie. Anything else (e.g. "unranked", missing) is stored as unknown.
    const rawTier = (str(tournament?.tier) ?? str(serie?.tier))?.toLowerCase() ?? null;
    const tier = rawTier && /^[sabcd]$/.test(rawTier) ? rawTier : null;
    const score = (team: NormalizedTeam | null): number | null => {
      if (!team || !Array.isArray(m.results)) return null;
      const result = m.results.find((r) => ident(obj(r)?.team_id) === team.externalId);
      const s = obj(result)?.score;
      return typeof s === "number" && Number.isFinite(s) ? s : null;
    };
    const team1 = teams[0] || null, team2 = teams[1] || null;
    const state = str(m.status);
    // PandaScore: postponed retains the OLD scheduled_at, so it is not a
    // newly confirmed time. A new time is announced only with rescheduled=true.
    const officialSchedule = toUtcIso(str(m.scheduled_at));
    const actualKickoff = toUtcIso(str(m.begin_at));
    const originalSchedule = toUtcIso(str(m.original_scheduled_at));
    const newTimeConfirmed = m.rescheduled === true && officialSchedule !== null &&
      (originalSchedule === null || officialSchedule !== originalSchedule);
    const delayed = state === "postponed" ||
      (state === "not_started" && newTimeConfirmed);
    const status: NormalizedMatch["status"] =
      state === "running" ? "live" : state === "finished" ? "finished" :
      state === "cancelled" || state === "canceled" ? "cancelled" :
      delayed ? "postponed" : "upcoming";
    // Pending matches may return a placeholder 0:0 in results. Never persist
    // those as a score until PandaScore confirms the match is running/finished.
    const hasStarted = status === "live" || status === "finished";
    return [{
      sourceId: "pandascore",
      sourceUrl: "https://api.pandascore.co/csgo/matches/" + encodeURIComponent(externalId),
      fetchedAt,
      externalId,
      tournament: tournamentId && eventName
        ? { externalId: tournamentId, name: eventName, tier } : null,
      stage: eventStage,
      team1, team2,
      // PandaScore supplies the actual kickoff in begin_at for running AND
      // finished matches. Historical /past rows can lack scheduled_at entirely.
      // Without this fallback, valid older results have no date and the Elo
      // model rejects them. Never borrow begin_at for an unconfirmed delay.
      scheduledAt: delayed
        ? (newTimeConfirmed ? officialSchedule : null)
        : status === "live" || status === "finished"
          ? (actualKickoff ?? officialSchedule)
          : (officialSchedule ?? (status === "upcoming" ? actualKickoff : null)),
      format: normalizeFormat(m.number_of_games as string | number | null),
      status,
      team1Score: hasStarted ? score(team1) : null,
      team2Score: hasStarted ? score(team2) : null,
      isLan: pandaIsLan(tournament?.type),
    }];
  });
}
