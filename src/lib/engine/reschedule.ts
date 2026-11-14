/**
 * One rule for "a postponed fixture whose new time is confirmed" (audit F07/Z0, 2026-11-14).
 * PandaScore marks a fixture `postponed` when it publishes a time different from the original
 * (`rescheduled=true`); whole tier-S events (BLAST Rivals, 11-13/11) arrive that way and keep
 * `postponed` until they go live. A confirmed reschedule is a normal pre-game fixture: it has an
 * announced time and the row was rechecked by id recently. An unannounced delay (no time) or a
 * time we can no longer vouch for (stale recheck) is NOT confirmed.
 * Used by the Painel (`scheduleState`), Elo publication (`modelStatus`), every shadow recorder
 * (`shadowEligible`) and the ML dataset; mirrored in SQL by `guard_shadow_forecast` (migration 0177).
 */
export const RESCHEDULE_EVIDENCE_FRESH_MS = 30 * 60_000;

export type RescheduleRow = { status?: string | null; scheduled_at?: string | null; fetched_at?: string | null };

export function confirmedReschedule(m: RescheduleRow, now: number): boolean {
  if (m.status !== "postponed") return false;
  const kickoff = m.scheduled_at ? Date.parse(m.scheduled_at) : NaN;
  const checked = m.fetched_at ? Date.parse(m.fetched_at) : NaN;
  return Number.isFinite(kickoff) && Number.isFinite(checked) && checked <= now + 60_000 &&
    now - checked <= RESCHEDULE_EVIDENCE_FRESH_MS;
}

/** A fixture the forecasting pipeline may forecast: upcoming, or a confirmed reschedule. */
export function forecastableStatus(m: RescheduleRow, now: number): boolean {
  return m.status === "upcoming" || confirmedReschedule(m, now);
}
