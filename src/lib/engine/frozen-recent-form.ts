import { ELO_RESULT_EMBARGO_MS, isResolvedMatch, type EloFixture } from "./elo";

/** Context only. Frozen when a new prediction is recorded.
 * Form never feeds the existing Elo probability or selects a winner.
 * Data cannot include a result whose 24h embargo had not expired
 * at the recording instant, even if kickoff is several days later.
 */
export type FrozenRecentForm = {
  cutoffAt: string;
  embargoHours: 24;
  maxSeries: 5;
  team1: { played: number; wins: number };
  team2: { played: number; wins: number };
};

export function freezeRecentForm(
  history: readonly EloFixture[],
  team1Id: string,
  team2Id: string,
  now: number,
  scheduledAt: string,
): FrozenRecentForm {
  const kickoff = Date.parse(scheduledAt);
  if (!team1Id || !team2Id || team1Id === team2Id ||
    !Number.isFinite(kickoff) || !Number.isFinite(now)) {
    throw new Error("Não é possível congelar forma com IDs ou horário inválidos.");
  }
  const cutoff = Math.min(now, kickoff) - ELO_RESULT_EMBARGO_MS;
  const eligible = history.filter(m => isResolvedMatch(m) &&
    Date.parse(m.scheduledAt!) < cutoff)
    .sort((a, b) => Date.parse(b.scheduledAt!) - Date.parse(a.scheduledAt!) ||
      b.id.localeCompare(a.id));

  const team = (id: string) => {
    const games = eligible.filter(m => m.team1Id === id || m.team2Id === id).slice(0, 5);
    return {
      played: games.length,
      wins: games.filter(m => m.team1Score! > m.team2Score!
        ? m.team1Id === id : m.team2Id === id).length,
    };
  };
  return { cutoffAt: new Date(cutoff).toISOString(), embargoHours: 24,
    maxSeries: 5, team1: team(team1Id), team2: team(team2Id) };
}
