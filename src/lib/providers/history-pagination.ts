/**
 * Cursor persisted in data_sync_logs.details for the historical PandaScore job.
 * Walk backward through finished matches instead of rotating the same 12 pages.
 * Once the provider returns its last page, restart at page 1 to catch late corrections.
 */
export interface HistoryCursorRecord {
  details?: unknown;
}

export function nextHistoricalPage(lastRun: HistoryCursorRecord | null | undefined): number {
  const details = lastRun?.details;
  if (!details || typeof details !== "object" || Array.isArray(details)) return 1;
  const cursor = details as Record<string, unknown>;
  const previous = cursor.historyPage;
  if (cursor.historyExhausted === true) return 1;
  if (typeof previous !== "number" || !Number.isSafeInteger(previous) ||
    previous < 1 || previous >= 1000) return 1;
  return previous + 1;
}
