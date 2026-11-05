import {next2026ArchivePage} from "./history-2026";

/**
 * CS2-era archive: every finished PandaScore CS fixture from the CS2 release
 * (2023-09-27 UTC) to today, newest → oldest, with the same boundary rule and
 * durable checkpoint as the 2026 archive but its own job type
 * (`scheduled_history_cs2`). It deliberately re-walks 2026 too: those rows
 * were imported while the tournament tier was still dropped, and an
 * idempotent re-import is what fills `tournaments.tier` for them.
 * Only official results; nothing is inferred or filled in.
 */
export const CS2_ARCHIVE_START=Date.parse("2023-09-27T00:00:00.000Z");
export const CS2_ARCHIVE_END=Number.POSITIVE_INFINITY;
// Same batch size as the proven 2026 archive (fits the worker time limit).
export const CS2_ARCHIVE_PAGES_PER_BATCH=2;

/** Page to fetch next; null once the CS2 boundary is confirmed (never restarts silently). */
export function nextCs2ArchivePage(last:{details?:unknown}|null|undefined):number|null{
  return next2026ArchivePage(last);
}
