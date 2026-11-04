import { ELO_RESULT_EMBARGO_MS, isResolvedMatch, type EloFixture } from "./elo";
import { stageKind, type V5Stage } from "./v5-lab";

export type PhaseResult = { played: number; wins: number };
export type TeamPhaseHistory = { group: PhaseResult; playoff: PhaseResult };

/** Pre-match, same-tournament summary. Only officially finished series whose
 * kickoff is at least 24h before the forecast was recorded. No odds, names,
 * inferred fatigue, retrospective patches or post-match winner information.
 */
export type FrozenStageTrajectory = {
  version: "stage-trajectory-v1";
  tournamentId: string;
  stageAtRecording: string | null;
  phaseAtRecording: V5Stage;
  recordedAt: string;
  resultCutoffAt: string;
  team1: TeamPhaseHistory;
  team2: TeamPhaseHistory;
};

export function freezeStageTrajectory(
  fixtures: readonly EloFixture[],
  target: {
    id: string; tournamentId: string | null | undefined;
    stage: string | null | undefined;
    team1Id: string; team2Id: string; scheduledAt: string;
  },
  recordedAtMs: number,
): FrozenStageTrajectory | null {
  const kickoff = Date.parse(target.scheduledAt);
  if (!target.tournamentId || !target.team1Id || !target.team2Id ||
    target.team1Id === target.team2Id || !Number.isFinite(kickoff) ||
    !Number.isFinite(recordedAtMs) || recordedAtMs >= kickoff) return null;

  // The result embargo applies at recording time, NOT at future kickoff.
  const cutoff = Math.min(kickoff, recordedAtMs) - ELO_RESULT_EMBARGO_MS;
  const empty = (): TeamPhaseHistory => ({
    group: { played: 0, wins: 0 },
    playoff: { played: 0, wins: 0 },
  });
  const team1 = empty(), team2 = empty();
  const seen = new Set<string>();
  for (const m of fixtures) {
    if (m.id === target.id || seen.has(m.id) ||
      m.tournamentId !== target.tournamentId ||
      !isResolvedMatch(m) || !m.scheduledAt ||
      Date.parse(m.scheduledAt) >= cutoff) continue;
    const phase = stageKind(m.stage);
    if (phase === "unknown") continue;
    seen.add(m.id);
    const winner = m.team1Score! > m.team2Score! ? m.team1Id : m.team2Id;
    for (const [id, record] of [[target.team1Id, team1], [target.team2Id, team2]] as const) {
      if (m.team1Id !== id && m.team2Id !== id) continue;
      record[phase].played++;
      if (winner === id) record[phase].wins++;
    }
  }

  return {
    version: "stage-trajectory-v1", tournamentId: target.tournamentId,
    stageAtRecording: target.stage ?? null,
    phaseAtRecording: stageKind(target.stage),
    recordedAt: new Date(recordedAtMs).toISOString(),
    resultCutoffAt: new Date(cutoff).toISOString(),
    team1, team2,
  };
}
