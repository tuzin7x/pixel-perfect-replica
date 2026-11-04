import { accuracy, brierScore, calibrationBins, logLoss, type Resolved } from "./metrics";
import { isCompleteSeriesScore } from "./series";

/** Elo simples e reproduzível, independente de odds, usando apenas vencedores confirmados. */
export const ELO_VERSION = "elo-series-v1";
export const ELO_INITIAL = 1500;
export const ELO_K = 24;
export const ELO_DIVISOR = 400;
// Conservative data-availability embargo: a finished match can influence a
// subsequent match only after at least 24 hours from its scheduled start.
export const ELO_RESULT_EMBARGO_MS = 24 * 60 * 60 * 1000;

export interface EloFixture {
  id: string;
  team1Id: string | null;
  team2Id: string | null;
  team1Score: number | null;
  team2Score: number | null;
  scheduledAt: string | null;
  status: string;
  format?: string | null;
  /** Provider-supplied event metadata, context only; never changes Elo ratings. */
  tournamentId?: string | null;
  stage?: string | null;
}

export interface EloTeam {
  id: string;
  rating: number;
  games: number;
  wins: number;
  losses: number;
}

export interface EloPrediction {
  matchId: string;
  team1: EloTeam;
  team2: EloTeam;
  probability1: number;
  probability2: number;
  /** Only for interpreting ratings. Not a guarantee of success. */
  ratingDifference: number;
  historicalSamples: number;
  sufficientData: boolean;
}

export interface EloEvaluation {
  count: number;
  brier: number | null;
  logLoss: number | null;
  accuracy: number | null;
  calibration: ReturnType<typeof calibrationBins>;
  from: string | null;
  to: string | null;
}

export interface EloReport {
  version: string;
  finishedCount: number;
  teams: EloTeam[];
  predictions: EloPrediction[];
  evaluation: EloEvaluation;
  trainingCutoff: string | null;
}

function team(id: string, current: Map<string, EloTeam>): EloTeam {
  const existing = current.get(id);
  if (existing) return existing;
  const fresh: EloTeam = { id, rating: ELO_INITIAL, games: 0, wins: 0, losses: 0 };
  current.set(id, fresh);
  return fresh;
}

export function eloProbability(rating1: number, rating2: number): number {
  if (!Number.isFinite(rating1) || !Number.isFinite(rating2)) throw new Error("Rating inválido.");
  return 1 / (1 + 10 ** ((rating2 - rating1) / ELO_DIVISOR));
}

const ordered = (a: EloFixture, b: EloFixture) =>
  (a.scheduledAt ?? "").localeCompare(b.scheduledAt ?? "") || a.id.localeCompare(b.id);

export function isResolvedMatch(m: EloFixture): boolean {
  return m.status === "finished" && !!m.scheduledAt && !!m.team1Id && !!m.team2Id
    && m.team1Id !== m.team2Id
    && Number.isFinite(Date.parse(m.scheduledAt))
    && isCompleteSeriesScore({format:m.format,team1_score:m.team1Score,team2_score:m.team2Score});
}

/**
 * Walk-forward evaluation: a prediction is scored against the actual result
 * BEFORE ratings are updated with that result. No future information leaks.
 *
 * Predictions for unfinished matches are based on completed games strictly before
 * their start time. Upcoming/live games cannot change historical ratings.
 */
export function buildEloReport(fixtures: EloFixture[], minTrainingMatches = 50): EloReport {
  const resolved = fixtures.filter(isResolvedMatch).sort(ordered);
  const current = new Map<string, EloTeam>();
  const evaluation: Resolved[] = [];
  const evaluatedDates: string[] = [];
  // Backtest each match using only outcomes that began >=24 hours earlier.
  // We do not have official series end times yet, hence the conservative embargo.
  const pending: EloFixture[] = [];
  let matureCutoff: string | null = null;
  const applyResult = (match: EloFixture) => {
    const a = team(match.team1Id!, current);
    const b = team(match.team2Id!, current);
    const p = eloProbability(a.rating, b.rating);
    const outcome = match.team1Score! > match.team2Score! ? 1 : 0;
    const delta = ELO_K * (outcome - p);
    a.rating += delta;
    b.rating -= delta;
    a.games++; b.games++;
    a.wins += outcome; b.wins += 1 - outcome;
    a.losses += 1 - outcome; b.losses += outcome;
    matureCutoff = match.scheduledAt;
  };
  const matureUpTo = (timestamp: number) => {
    while (pending.length && Date.parse(pending[0]!.scheduledAt!) + ELO_RESULT_EMBARGO_MS <= timestamp) {
      applyResult(pending.shift()!);
    }
  };
  for (const match of resolved) {
    const time = Date.parse(match.scheduledAt!);
    if (!Number.isFinite(time)) continue;
    matureUpTo(time);
    const a = team(match.team1Id!, current);
    const b = team(match.team2Id!, current);
    const p = eloProbability(a.rating, b.rating);
    const result = match.team1Score! > match.team2Score! ? 1 : 0;
    const previousGames = [...current.values()].reduce((sum, item) => sum + item.games, 0) / 2;
    if (previousGames >= minTrainingMatches && a.games >= 5 && b.games >= 5) {
      evaluation.push({ p, outcome: result as 0 | 1 });
      evaluatedDates.push(match.scheduledAt!);
    }
    pending.push(match);
  }
  // Only results old enough to have cleared the embargo affect today's ranking.
  matureUpTo(Date.now());
  const cutoff = String(matureCutoff ?? "");

  const predictions = fixtures
    .filter((m) => (m.status === "upcoming" || m.status === "live") &&
      m.team1Id && m.team2Id && m.team1Id !== m.team2Id &&
      (!!m.scheduledAt && (!cutoff || m.scheduledAt > cutoff)))
    .map((match): EloPrediction => {
      const a = current.get(match.team1Id!) ??
        { id: match.team1Id!, rating: ELO_INITIAL, games: 0, wins: 0, losses: 0 };
      const b = current.get(match.team2Id!) ??
        { id: match.team2Id!, rating: ELO_INITIAL, games: 0, wins: 0, losses: 0 };
      const probability1 = eloProbability(a.rating, b.rating);
      return {
        matchId: match.id, team1: { ...a }, team2: { ...b },
        probability1, probability2: 1 - probability1,
        ratingDifference: a.rating - b.rating,
        historicalSamples: resolved.length,
        sufficientData: resolved.length >= minTrainingMatches && a.games >= 5 && b.games >= 5,
      };
    });

  return {
    version: ELO_VERSION,
    finishedCount: resolved.length,
    teams: [...current.values()].sort((a, b) => b.rating - a.rating).map((t) => ({ ...t })),
    predictions,
    evaluation: {
      count: evaluation.length,
      brier: evaluation.length ? brierScore(evaluation) : null,
      logLoss: evaluation.length ? logLoss(evaluation) : null,
      accuracy: evaluation.length ? accuracy(evaluation) : null,
      calibration: evaluation.length ? calibrationBins(evaluation, 5) : [],
      from: evaluatedDates[0] ?? null,
      to: evaluatedDates.at(-1) ?? null,
    },
    trainingCutoff: cutoff || null,
  };
}
