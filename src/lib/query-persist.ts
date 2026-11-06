/**
 * Instant repeat visits: the React Query cache is saved to localStorage
 * (throttled) and restored synchronously before the first render, so pages
 * show the last known data immediately and refresh in the background.
 * Auth queries are never persisted; oversized entries are skipped; the store
 * is versioned and expires after 24h. Logging out clears the cache, which also
 * clears the stored copy.
 */
import { dehydrate, hydrate, type QueryClient } from "@tanstack/react-query";

const KEY = "7x-query-cache-v1";
const MAX_AGE_MS = 24 * 3600_000;
const MAX_ENTRY_CHARS = 350_000;
const MAX_TOTAL_CHARS = 3_500_000;

export function persistQueryCache(client: QueryClient) {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const saved = JSON.parse(raw) as { at: number; state: unknown };
      if (saved && Date.now() - saved.at < MAX_AGE_MS && saved.state) hydrate(client, saved.state as never);
      else window.localStorage.removeItem(KEY);
    }
  } catch { try { window.localStorage.removeItem(KEY); } catch { /* storage blocked */ } }

  let timer: ReturnType<typeof setTimeout> | null = null;
  const save = () => {
    timer = null;
    try {
      const state = dehydrate(client, {
        shouldDehydrateQuery: (q) => {
          if (q.state.status !== "success" || q.queryKey[0] === "auth") return false;
          try { return JSON.stringify(q.state.data).length <= MAX_ENTRY_CHARS; } catch { return false; }
        },
      });
      let json = JSON.stringify({ at: Date.now(), state });
      if (json.length > MAX_TOTAL_CHARS) {
        // Keep the most recently updated queries that fit.
        const queries = [...state.queries].sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt);
        const kept: typeof queries = []; let size = 0;
        for (const q of queries) { const n = JSON.stringify(q).length; if (size + n > MAX_TOTAL_CHARS) continue; kept.push(q); size += n; }
        json = JSON.stringify({ at: Date.now(), state: { ...state, queries: kept } });
      }
      window.localStorage.setItem(KEY, json);
    } catch { try { window.localStorage.removeItem(KEY); } catch { /* storage blocked */ } }
  };
  client.getQueryCache().subscribe(() => { if (!timer) timer = setTimeout(save, 1500); });
  window.addEventListener("pagehide", () => { if (timer) { clearTimeout(timer); save(); } });
}
