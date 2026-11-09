import { buildEloReport, ELO_INITIAL, type EloFixture, type EloPrediction, type EloReport, type EloTeam } from "@/lib/engine/elo";
import { pageByKickoff } from "@/lib/kickoff-pages";

/**
 * The exploratory Elo report shown on the match page ("Modelo" tab), the admin
 * page and /historico. Same fixture window everywhere: the newest
 * `ELO_REPORT_FIXTURES` fixtures by kickoff (all statuses; the engine itself
 * keeps only finished, format-consistent results and sorts them
 * chronologically), read in keyset pages (`pageByKickoff`) instead of OFFSET
 * pages, which re-read every skipped row (performance review round 2,
 * 2026-11-09). Rows without a kickoff never enter a rating or a prediction,
 * so excluding them changes nothing.
 */
export const ELO_REPORT_FIXTURES = 5000;

export async function loadEloReportFixtures(db: any): Promise<EloFixture[]> {
  const rows = await pageByKickoff(() => db.from("matches")
    .select("id,team1_id,team2_id,team1_score,team2_score,scheduled_at,status")
    .not("scheduled_at", "is", null), { ascending: false, max: ELO_REPORT_FIXTURES });
  return rows.map((m: any) => ({
    id: m.id, team1Id: m.team1_id, team2Id: m.team2_id,
    team1Score: m.team1_score, team2Score: m.team2_score,
    scheduledAt: m.scheduled_at, status: m.status,
  }));
}

export async function loadEloReport(db: any): Promise<EloReport> {
  return buildEloReport(await loadEloReportFixtures(db));
}

/** Compact, JSON-safe form of a report for the shared cache: every team's
 * state once, and each prediction by reference to its teams. */
export type EloCompact = {
  v: 1;
  finishedCount: number;
  evaluationCount: number;
  /** [id, rating, games, wins, losses] */
  teams: [string, number, number, number, number][];
  /** [matchId, team1Id, team2Id, probability1, sufficientData] */
  predictions: [string, string, string, number, boolean][];
};

/** What the match page needs from the report: its own prediction, its two
 * teams and the two counts. Identical for every signed-in viewer. */
export type MatchEloSlice = {
  prediction: EloPrediction | null;
  team1: EloTeam | null;
  team2: EloTeam | null;
  finishedCount: number;
  evaluationCount: number;
};

export function compactEloReport(report: EloReport): EloCompact {
  return {
    v: 1,
    finishedCount: report.finishedCount,
    evaluationCount: report.evaluation.count,
    teams: report.teams.map((t) => [t.id, t.rating, t.games, t.wins, t.losses]),
    predictions: report.predictions.map((p) => [p.matchId, p.team1.id, p.team2.id, p.probability1, p.sufficientData]),
  };
}

const freshTeam = (id: string): EloTeam => ({ id, rating: ELO_INITIAL, games: 0, wins: 0, losses: 0 });

/** Pure: the slice the old client computed with `predictions.find` / `teams.find`
 * on the full report (same numbers; see elo-report-view.test.ts). */
export function eloSlice(c: EloCompact, matchId: string, team1Id: string | null, team2Id: string | null): MatchEloSlice {
  const teams = new Map<string, EloTeam>();
  for (const [id, rating, games, wins, losses] of c.teams) teams.set(id, { id, rating, games, wins, losses });
  const row = c.predictions.find((p) => p[0] === matchId);
  let prediction: EloPrediction | null = null;
  if (row) {
    // buildEloReport uses the current state of each team, else a fresh 1500 team.
    const a = teams.get(row[1]) ?? freshTeam(row[1]);
    const b = teams.get(row[2]) ?? freshTeam(row[2]);
    prediction = {
      matchId: row[0], team1: { ...a }, team2: { ...b },
      probability1: row[3], probability2: 1 - row[3],
      ratingDifference: a.rating - b.rating,
      historicalSamples: c.finishedCount,
      sufficientData: row[4],
    };
  }
  return {
    prediction,
    team1: team1Id ? teams.get(team1Id) ?? null : null,
    team2: team2Id ? teams.get(team2Id) ?? null : null,
    finishedCount: c.finishedCount,
    evaluationCount: c.evaluationCount,
  };
}
