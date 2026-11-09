/**
 * Void audit (quant review 2026-11-09): when a pick or a shadow forecast is
 * voided, the fixture's kickoff and status AS SEEN at that moment are recorded
 * with the reason, so a later provider overwrite of `matches.scheduled_at`
 * cannot hide why it was voided. Pure; the outcome rules stay in settlement.ts.
 */
export type VoidAudit = { reason: string; seen_scheduled_at: string | null; seen_status: string | null; seen_at: string };

export function voidAudit(reason: string, m: { scheduled_at?: string | null; status?: string | null }, now = Date.now()): VoidAudit {
  return { reason, seen_scheduled_at: m.scheduled_at ?? null, seen_status: m.status ?? null, seen_at: new Date(now).toISOString() };
}

/** `shadow_forecasts.settle_reason` extended in place (the trigger already lets it be filled once):
 * "kickoff_changed|seen_scheduled_at=2026-11-09T18:00:00.000Z|seen_status=finished". */
export function shadowVoidReason(reason: string, m: { scheduled_at?: string | null; status?: string | null }): string {
  return `${reason}|seen_scheduled_at=${m.scheduled_at ?? "null"}|seen_status=${m.status ?? "null"}`;
}

/** Grouping key of a (possibly extended) settle_reason: the part before the first "|". */
export function voidReasonKey(reason: string | null | undefined): string {
  return (reason ?? "").split("|")[0] || "sem motivo";
}
