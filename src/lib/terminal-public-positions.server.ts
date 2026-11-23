/** Bounded, opt-in, read-only lookup of a wallet's CURRENT publicly held
 * shares on one Polymarket condition. Never runs in the background collector.
 * No credentials are required or forwarded to the public Data API.
 */
import {
  validatePublicPositionInput, parsePublicPositionPage,
  type PublicPositionSnapshot, type PublicPosition,
} from "@/features/terminal/lib/terminal-public-positions";

const PAGE_LIMIT = 100;
const MAX_PAGES = 3;
const CACHE_MS = 45_000;
const cache = new Map<string, { until: number; value: PublicPositionSnapshot }>();
const pending = new Map<string, Promise<PublicPositionSnapshot>>();

export async function readTerminalPublicPositions(raw: {
  wallet: string; conditionId: string;
}): Promise<PublicPositionSnapshot> {
  const { wallet, conditionId } = validatePublicPositionInput(raw);
  const key = `${wallet}:${conditionId}`;
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.until > now) return hit.value;
  const running = pending.get(key);
  if (running) return running;
  const work = (async () => {
    const positions: PublicPosition[] = [];
    const seen = new Set<string>();
    const labels = new Map<number, string>();
    const cursors = new Set<string>();
    let cursor: string | null = null;
    let partial = false;
    let reason: string | null = null;
    let pagesRead = 0;
    for (let page = 0; page < MAX_PAGES; page++) {
      const url = new URL("https://data-api.polymarket.com/v2/positions");
      url.searchParams.set("user", wallet);
      url.searchParams.set("condition", conditionId);
      // Archived OPEN books may still contain holdings. Inactive books remain
      // excluded by the upstream API; absence alone never proves disposal.
      url.searchParams.set("include_archived", "true");
      if (cursor) url.searchParams.set("cursor", cursor);
      else {
        url.searchParams.set("limit", String(PAGE_LIMIT));
        url.searchParams.set("status", "OPEN");
      }
      const res = await fetch(url, {
        signal: AbortSignal.timeout(6_000),
        headers: { accept: "application/json" },
      });
      if (!res.ok) throw new Error(`positions_public_api_${res.status}`);
      const pageData = parsePublicPositionPage(await res.json(), wallet, conditionId);
      pagesRead++;
      if (pageData.incomplete) {
        partial = true;
        reason = "invalid_or_ambiguous_source_rows";
      }
      for (const row of pageData.positions) {
        if (seen.has(row.tokenId)) {
          partial = true;
          reason = "duplicate_position_token";
          continue;
        }
        seen.add(row.tokenId);
        const label = row.outcome?.trim().toLowerCase();
        const prior = labels.get(row.outcomeIndex);
        if (label && prior && prior !== label) {
          partial = true;
          reason = "conflicting_outcome_labels";
          // Conflicting token/outcome mapping must not be used for inference.
          continue;
        }
        if (label) labels.set(row.outcomeIndex, label);
        positions.push(row);
      }
      if (!pageData.hasMore) break;
      if (!pageData.cursor || cursors.has(pageData.cursor)) {
        partial = true;
        reason = "pagination_cursor_missing_or_repeated";
        break;
      }
      cursors.add(pageData.cursor);
      cursor = pageData.cursor;
      if (page === MAX_PAGES - 1) {
        partial = true;
        reason = "pagination_page_limit";
      }
    }
    const result: PublicPositionSnapshot = {
      wallet, conditionId,
      checkedAt: new Date().toISOString(),
      status: partial ? "partial" : "complete",
      positions,
      pagesRead,
      reason,
    };
    cache.set(key, { until: Date.now() + CACHE_MS, value: result });
    if (cache.size > 150) cache.delete(cache.keys().next().value!);
    return result;
  })();
  pending.set(key, work);
  try { return await work; }
  finally { pending.delete(key); }
}
