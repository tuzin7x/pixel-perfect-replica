import type { NormalizedMatch } from "./types";

/** Same instant regardless of text format ("+00:00" from the DB vs "Z" from the provider). */
export function sameInstant(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return a === b;
  const x = Date.parse(a), y = Date.parse(b);
  return Number.isFinite(x) && Number.isFinite(y) ? x === y : a === b;
}

/**
 * What actually changed between a stored fixture and a provider snapshot.
 * Comparing timestamps as text marked every row as changed, so each live
 * poll rewrote ~120 rows and ran past the scheduler's time budget.
 */
export function liveRowDiff(
  row: { status: string; scheduled_at: string | null; team1_score: number | null; team2_score: number | null },
  match: Pick<NormalizedMatch, "status" | "scheduledAt" | "team1Score" | "team2Score">,
) {
  return {
    stateChanged: row.status !== match.status,
    scheduleChanged: !sameInstant(row.scheduled_at, match.scheduledAt),
    scoreChanged: row.team1_score !== match.team1Score || row.team2_score !== match.team2Score,
  };
}
