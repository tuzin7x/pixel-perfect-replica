/**
 * The managed Lovable schedule calls "full" every ~15 min reliably, while the
 * GitHub cron that drives the history archive ran only ~3 times a day. This
 * pure rule lets every other managed "full" call advance the CS2-era archive
 * or refresh the rosters of teams playing in the next 48h (alternating), so
 * the schedule refresh still happens at least every ~30 min.
 */
export const FULL_MAX_GAP_MS = 25 * 60_000;
export const HISTORY_MIN_GAP_MS = 10 * 60_000;

export function managedFullRotation(input: {
  now: number;
  lastFullOkAt: string | null;
  lastHistoryAt: string | null;
  historyExhausted: boolean;
  /** Last kickoff-roster run (evidence for tier C/D games). */
  lastRostersAt?: string | null;
}): "full" | "history_cs2" | "rosters" {
  const t = (s: string | null) => (s ? Date.parse(s) : NaN);
  const full = t(input.lastFullOkAt), hist = t(input.lastHistoryAt);
  // The schedule (upcoming / results) must never go stale.
  if (!Number.isFinite(full) || input.now - full >= FULL_MAX_GAP_MS) return "full";
  const ros = t(input.lastRostersAt ?? null);
  const due = (x: number) => !Number.isFinite(x) || input.now - x >= HISTORY_MIN_GAP_MS;
  const historyDue = !input.historyExhausted && due(hist);
  const rostersDue = due(ros);
  if (historyDue && rostersDue) {
    // Alternate: whichever ran longer ago (never run = oldest).
    const h = Number.isFinite(hist) ? hist : -Infinity, r = Number.isFinite(ros) ? ros : -Infinity;
    return r <= h ? "rosters" : "history_cs2";
  }
  if (rostersDue) return "rosters";
  if (historyDue) return "history_cs2";
  return "full";
}
