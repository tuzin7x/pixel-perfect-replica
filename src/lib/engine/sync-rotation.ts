/**
 * The managed Lovable schedule calls "full" every ~15 min reliably, while the
 * GitHub cron that drives the history archive ran only ~3 times a day. This
 * pure rule lets every other managed "full" call advance the CS2-era archive
 * or refresh the rosters of teams playing in the next 48h (alternating), so
 * the schedule refresh still happens at least every ~30 min.
 */
export const FULL_MAX_GAP_MS = 25 * 60_000;
export const HISTORY_MIN_GAP_MS = 10 * 60_000;
/** Rosters (kickoff rosters + the Liquipedia map/LAN collector) at least hourly
 * (analyst review 2026-11-09): once the last rosters run that really reached
 * Liquipedia is >= 40 min old, rosters win over the archive; at >= 55 min they
 * also win over a schedule refresh that is < 40 min old (the live sync keeps
 * running every minute meanwhile). */
export const ROSTERS_PRIORITY_MS = 40 * 60_000;
export const ROSTERS_OVERDUE_MS = 55 * 60_000;
export const FULL_HARD_GAP_MS = 40 * 60_000;

export function managedFullRotation(input: {
  now: number;
  lastFullOkAt: string | null;
  lastHistoryAt: string | null;
  historyExhausted: boolean;
  /** Last kickoff-roster run (evidence for tier C/D games). */
  lastRostersAt?: string | null;
  /** Last rosters run whose Liquipedia step made >= 1 request (null/absent = unknown: the rule uses lastRostersAt). */
  lastRostersMapsAt?: string | null;
}): "full" | "history_cs2" | "rosters" {
  const t = (s: string | null) => (s ? Date.parse(s) : NaN);
  const full = t(input.lastFullOkAt), hist = t(input.lastHistoryAt);
  const ros = t(input.lastRostersAt ?? null);
  const due = (x: number) => !Number.isFinite(x) || input.now - x >= HISTORY_MIN_GAP_MS;
  const rostersDue = due(ros);
  // Staleness of the Liquipedia collection: the newer of "maps really ran" and
  // nothing known (then the plain rosters timestamp).
  const maps = input.lastRostersMapsAt !== undefined ? t(input.lastRostersMapsAt) : ros;
  const rostersAge = Number.isFinite(maps) ? input.now - maps : Infinity;
  const fullAge = Number.isFinite(full) ? input.now - full : Infinity;
  if (rostersDue && rostersAge >= ROSTERS_OVERDUE_MS && fullAge < FULL_HARD_GAP_MS) return "rosters";
  // The schedule (upcoming / results) must never go stale.
  if (fullAge >= FULL_MAX_GAP_MS) return "full";
  if (rostersDue && rostersAge >= ROSTERS_PRIORITY_MS) return "rosters";
  const historyDue = !input.historyExhausted && due(hist);
  if (historyDue && rostersDue) {
    // Alternate: whichever ran longer ago (never run = oldest).
    const h = Number.isFinite(hist) ? hist : -Infinity, r = Number.isFinite(ros) ? ros : -Infinity;
    return r <= h ? "rosters" : "history_cs2";
  }
  if (rostersDue) return "rosters";
  if (historyDue) return "history_cs2";
  return "full";
}

/** Pure: newest rosters log row (newest first, `skipped` rows excluded by the
 * caller) whose Liquipedia map step made >= 1 request; null when none of them
 * did (e.g. the step ran out of time), so the rotation treats it as stale. */
export function lastRostersMapsAt(rows: readonly { started_at: string; details: unknown }[]): string | null {
  for (const r of rows) {
    const d = r.details && typeof r.details === "object" ? (r.details as Record<string, unknown>)["liquipediaMaps"] : null;
    const req = d && typeof d === "object" ? (d as Record<string, unknown>)["requests"] : null;
    if (typeof req === "number" && req > 0) return r.started_at;
  }
  return null;
}
