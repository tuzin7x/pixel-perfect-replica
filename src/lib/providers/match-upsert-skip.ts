/**
 * Performance v1 (2026-11-10): the bulk PandaScore upsert rewrote every row of every
 * page, also the archive pages of games finished long ago (~29 000 writes a day on
 * `matches`). Each write of a published table is decoded by Supabase Realtime, whose
 * polling query was 43 % of the database time. A stored fixture that is already CLOSED
 * (finished / cancelled) and identical in every column the import writes is skipped;
 * open fixtures are always written (their `fetched_at` is evidence, see schedule-board).
 */
export type ComparableMatchRow = {
  status: string; scheduled_at: string | null; format: string | null; stage: string | null;
  team1_id: string | null; team2_id: string | null; tournament_id: string | null;
  team1_score: number | null; team2_score: number | null; is_lan: boolean | null; source_url: string | null;
};

const CLOSED = new Set(["finished", "cancelled"]);
const sameTime = (a: string | null, b: string | null): boolean =>
  a === b || (a !== null && b !== null && Date.parse(a) === Date.parse(b));

/** Pure: true when writing `next` over the stored closed row would change nothing. */
export function closedRowUnchanged(prev: ComparableMatchRow | null | undefined, next: ComparableMatchRow): boolean {
  if (!prev || !CLOSED.has(prev.status) || prev.status !== next.status) return false;
  return sameTime(prev.scheduled_at, next.scheduled_at)
    && (prev.format ?? null) === (next.format ?? null) && (prev.stage ?? null) === (next.stage ?? null)
    && (prev.team1_id ?? null) === (next.team1_id ?? null) && (prev.team2_id ?? null) === (next.team2_id ?? null)
    && (prev.tournament_id ?? null) === (next.tournament_id ?? null)
    && (prev.team1_score ?? null) === (next.team1_score ?? null) && (prev.team2_score ?? null) === (next.team2_score ?? null)
    && (prev.is_lan ?? null) === (next.is_lan ?? null) && (prev.source_url ?? null) === (next.source_url ?? null);
}
