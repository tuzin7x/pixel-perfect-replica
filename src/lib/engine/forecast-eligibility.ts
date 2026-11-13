import { kickoffDriftAccepted } from "./forecast-integrity";

/**
 * Whether a recorded shadow forecast may be used for a fixture (audit A5, 2026-11-13).
 * Orientation by team ids alone accepted, e.g., a VOID BO3 snapshot of 10/11 as the candidate of a
 * BO1 on 14/11 between the same teams. A forecast is usable only if:
 * - its probability is a real probability (0 < p < 1);
 * - it was not voided (a void row belongs to a fixture that no longer exists as forecast);
 * - its format is the fixture's format;
 * - its kickoff is the fixture's kickoff, or within the CURRENT drift rule (+-6 h, recorded before
 *   both the planned and the real start: `kickoffDriftAccepted`, R16);
 * - it was recorded before its own kickoff and after its data cutoff.
 * For a NEW decision (fixture still upcoming/postponed) the row must also be unsettled (`pending`).
 * A historical read (live/finished fixture: display of what was recorded) accepts settled rows.
 * This never touches `pregame_opinions`: a frozen official pick is read from the ledger, not here.
 */
export type ForecastRow = { outcome?: string | null; format?: string | null; scheduled_at?: string | null;
  created_at: string; data_cutoff_at?: string | null; team1_prob: unknown };
export type FixtureNow = { format?: string | null; scheduled_at?: string | null; status?: string | null };

export const DECISION_STATUSES = ["upcoming", "postponed"] as const;

export function forDecision(f: FixtureNow): boolean {
  return (DECISION_STATUSES as readonly string[]).includes(String(f.status ?? ""));
}

export function forecastUsable(r: ForecastRow, f: FixtureNow): boolean {
  const p = Number(r.team1_prob);
  if (!Number.isFinite(p) || p <= 0 || p >= 1) return false;
  if (r.outcome === "void") return false;
  if (forDecision(f) && (r.outcome ?? "pending") !== "pending") return false;
  if (!r.format || !f.format || r.format.toUpperCase() !== f.format.toUpperCase()) return false;
  if (!r.scheduled_at || !f.scheduled_at) return false;
  const created = Date.parse(r.created_at), own = Date.parse(r.scheduled_at);
  if (!Number.isFinite(created) || !Number.isFinite(own) || created >= own) return false;
  if (r.data_cutoff_at) { const c = Date.parse(r.data_cutoff_at); if (!Number.isFinite(c) || c >= created) return false; }
  return Date.parse(f.scheduled_at) === own || kickoffDriftAccepted(r.scheduled_at, f.scheduled_at, r.created_at);
}
