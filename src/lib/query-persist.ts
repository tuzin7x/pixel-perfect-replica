/**
 * Instant repeat visits: the React Query cache is saved to localStorage
 * (throttled) and restored synchronously before the first render, so pages
 * show the last known data immediately and refresh in the background.
 * Auth queries are never persisted; oversized entries are skipped; the store
 * is versioned and expires after 24h. Logging out clears the cache, which also
 * clears the stored copy.
 */
import { hydrate, type QueryClient } from "@tanstack/react-query";

const KEY = "7x-query-cache-v2"; // v2 (2026-11-09): drops stores that still hold SSR public queries
const MAX_AGE_MS = 24 * 3600_000;
const MAX_ENTRY_CHARS = 350_000;
const MAX_TOTAL_CHARS = 3_500_000;

/** Query keys used by server-rendered public pages; never persisted (hydration must match the server). */
export const SSR_PUBLIC_KEYS = new Set(["public_bot_stats_v3", "public_ledger_v1", "bankrolls_v5"]);

/**
 * True when the JSON text of `value` is certainly longer than `limit`, found WITHOUT serialising
 * it: a lower bound of the length is added up (a string counts its characters and quotes, a key
 * its characters, quotes and colon, anything else one character) and the walk stops as soon as
 * the bound passes the limit. The Painel's dossiers are ~1,4 MB against a 350 KB limit:
 * serialising them whole only to throw the text away was a 100-150 ms task on a phone
 * (performance v2, 2026-11-10). `false` decides nothing: the caller then measures the real text.
 */
export function jsonCertainlyLongerThan(value: unknown, limit: number): boolean {
  let bound = 0;
  const stack: unknown[] = [value];
  while (stack.length) {
    const v = stack.pop();
    if (typeof v === "string") bound += v.length + 2;
    else if (v !== null && typeof v === "object") {
      // A custom `toJSON` (a Date, a class) may serialise to anything: counted as one character.
      if (typeof (v as { toJSON?: unknown }).toJSON === "function") bound += 1;
      else if (Array.isArray(v)) { bound += 2; for (const item of v) stack.push(item); }
      else {
        bound += 2;
        for (const key of Object.keys(v)) {
          const child = (v as Record<string, unknown>)[key];
          // JSON leaves these properties out.
          if (child === undefined || typeof child === "function" || typeof child === "symbol") continue;
          bound += key.length + 3;
          stack.push(child);
        }
      }
    } else bound += 1;
    if (bound > limit) return true;
  }
  return false;
}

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
  // Each query is serialised once per value (performance v2, 2026-11-10): the whole cache used
  // to be stringified twice on every save, a 70-100 ms task on a phone every 1,5 s while the
  // Painel is open (the odds stream changes the cache once per second). Now only the queries
  // whose data changed are stringified again and a save with nothing new writes nothing. The
  // stored shape is the one `dehydrate` produces (`hydrate` reads it back unchanged).
  const serialised = new Map<string, { data: unknown; ok: boolean; json: string; updatedAt: number }>();
  let lastSaved = "";
  const save = () => {
    timer = null;
    try {
      const entries: { json: string; updatedAt: number }[] = [];
      const seen = new Set<string>();
      let fresh = false, keys = "";
      for (const q of client.getQueryCache().getAll()) {
        if (q.state.status !== "success" || q.queryKey[0] === "auth") continue;
        // Queries rendered by server-rendered public pages (landing, /auth, /auditoria) are not
        // restored before hydration: the server draws "—" and a restored value made React
        // discard the HTML (error #418 on every repeat visit; bug hunter review 2026-11-09).
        if (SSR_PUBLIC_KEYS.has(String(q.queryKey[0]))) continue;
        seen.add(q.queryHash);
        let entry = serialised.get(q.queryHash);
        if (!entry || entry.data !== q.state.data) {
          fresh = true;
          entry = { data: q.state.data, ok: false, json: "", updatedAt: q.state.dataUpdatedAt };
          try {
            // Oversized entries are skipped (same limit as before, on the data alone): the ones
            // that are certainly too big without being serialised at all, the rest by the real
            // length of their text, which is then reused (the data is serialised once, not twice).
            const dataJson = jsonCertainlyLongerThan(q.state.data, MAX_ENTRY_CHARS) ? null : JSON.stringify(q.state.data);
            if (dataJson !== null && dataJson.length <= MAX_ENTRY_CHARS) {
              const { data: _data, ...rest } = q.state;
              const restJson = JSON.stringify(rest);
              const stateJson = restJson === "{}" ? `{"data":${dataJson}}` : `{"data":${dataJson},${restJson.slice(1)}`;
              const metaJson = q.meta ? JSON.stringify(q.meta) : undefined;
              entry.json = `{"dehydratedAt":${JSON.stringify(q.state.dataUpdatedAt)},"state":${stateJson},"queryKey":${JSON.stringify(q.queryKey)},"queryHash":${JSON.stringify(q.queryHash)}${metaJson ? `,"meta":${metaJson}` : ""}}`;
              entry.ok = true;
            }
          } catch { /* not serialisable: never persisted */ }
          serialised.set(q.queryHash, entry);
        }
        if (!entry.ok) continue;
        entries.push(entry);
        keys += q.queryHash + "\n";
      }
      for (const hash of serialised.keys()) if (!seen.has(hash)) serialised.delete(hash);
      if (!fresh && keys === lastSaved) return;
      let kept = entries;
      if (entries.reduce((n, e) => n + e.json.length + 1, 0) > MAX_TOTAL_CHARS) {
        // Keep the most recently updated queries that fit.
        kept = []; let size = 0;
        for (const e of [...entries].sort((a, b) => b.updatedAt - a.updatedAt)) {
          if (size + e.json.length + 1 > MAX_TOTAL_CHARS) continue;
          kept.push(e); size += e.json.length + 1;
        }
      }
      window.localStorage.setItem(KEY, `{"at":${Date.now()},"state":{"mutations":[],"queries":[${kept.map((e) => e.json).join(",")}]}}`);
      lastSaved = keys;
    } catch { lastSaved = ""; try { window.localStorage.removeItem(KEY); } catch { /* storage blocked */ } }
  };
  client.getQueryCache().subscribe(() => { if (!timer) timer = setTimeout(save, 1500); });
  window.addEventListener("pagehide", () => { if (timer) { clearTimeout(timer); save(); } });
}
