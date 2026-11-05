/**
 * The managed Lovable schedule calls "full" every ~15 min reliably, while the
 * GitHub cron that drives the history archive ran only ~3 times a day. This
 * pure rule lets every other managed "full" call advance the CS2-era archive
 * instead, so the schedule refresh still happens at least every ~30 min.
 */
export const FULL_MAX_GAP_MS = 25 * 60_000;
export const HISTORY_MIN_GAP_MS = 10 * 60_000;

export function managedFullRotation(input: {
  now: number;
  lastFullOkAt: string | null;
  lastHistoryAt: string | null;
  historyExhausted: boolean;
}): "full" | "history_cs2" {
  const t = (s: string | null) => (s ? Date.parse(s) : NaN);
  const full = t(input.lastFullOkAt), hist = t(input.lastHistoryAt);
  // The schedule (upcoming / results) must never go stale.
  if (!Number.isFinite(full) || input.now - full >= FULL_MAX_GAP_MS) return "full";
  if (input.historyExhausted) return "full";
  if (Number.isFinite(hist) && input.now - hist < HISTORY_MIN_GAP_MS) return "full";
  return "history_cs2";
}
