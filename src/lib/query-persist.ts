/**
 * Instant repeat visits: the React Query cache is saved to localStorage
 * (throttled) and restored synchronously before the first render, so pages
 * show the last known data immediately and refresh in the background.
 * Auth queries are never persisted; oversized entries are skipped; the store
 * is versioned and expires after 24h. Logging out clears the cache, which also
 * clears the stored copy.
 *
 * Re-audit F08 (2026-11-14): the store belongs to ONE account. It records the user id of the
 * Supabase session it was saved under and is restored only for that same id; the in-memory cache
 * is emptied whenever the session's user changes (A->B without an observed SIGNED_OUT, a login in
 * another tab, an expired session replaced by another account), so data read under one account's
 * RLS (me, notifications, picks, admin) never renders for another. RLS itself was never bypassed.
 */
import { hydrate, type DehydratedState, type QueryClient } from "@tanstack/react-query";
import { terminalKeys } from "./pro-terminal-view";

// v3 (2026-11-14, re-audit F08): stores without the owner id are dropped (they may hold another account's data).
const KEY = "7x-query-cache-v4"; // v4 (2026-11-23): "me" gained isOwner/canAdministrate (cargos owner > admin > moderador)
const OLD_KEYS = ["7x-query-cache-v2", "7x-query-cache-v3"];
const SESSION_KEY_RE = /^sb-.+-auth-token$/;
/** Two different users in two session keys: nothing is restored or saved until one remains. */
export const AMBIGUOUS_OWNER = "\u0000ambiguous";
const MAX_AGE_MS = 24 * 3600_000;
const MAX_ENTRY_CHARS = 350_000;
const MAX_TOTAL_CHARS = 3_500_000;

/** Query keys used by server-rendered public pages; never persisted (hydration must match the server). */
export const SSR_PUBLIC_KEYS = new Set(["public_bot_stats_v3", "public_ledger_v1"]);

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

/** localStorage key of this project's Supabase session (supabase-js default), when the URL is known. */
export function projectSessionKey(): string | null {
  try {
    const url = import.meta.env["VITE_SUPABASE_URL"] as string | undefined;
    return url ? `sb-${new URL(url).hostname.split(".")[0]}-auth-token` : null;
  } catch { return null; }
}

/**
 * User id of the Supabase session kept in `storage`, read synchronously before the first render
 * (cache scoping only: every request is still authorised by the token and RLS). Null = no session.
 * Only the project's own key when known; otherwise every `sb-*-auth-token` key, and two different
 * users there are AMBIGUOUS_OWNER.
 */
export function sessionOwner(storage: Storage, key: string | null = projectSessionKey()): string | null {
  const ids = new Set<string>();
  const read = (k: string) => {
    try {
      const v = JSON.parse(storage.getItem(k) ?? "null") as { user?: { id?: unknown } } | null;
      if (typeof v?.user?.id === "string" && v.user.id) ids.add(v.user.id);
    } catch { /* not a session */ }
  };
  try {
    if (key) read(key);
    else for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (k && SESSION_KEY_RE.test(k)) read(k); }
  } catch { return null; }
  return ids.size > 1 ? AMBIGUOUS_OWNER : [...ids][0] ?? null;
}

const owners = new WeakMap<QueryClient, { owner: string | null }>();

/**
 * Called on every auth event with the session's user id (re-audit F08). A different id than the
 * cache's owner empties the whole in-memory cache first (the stored copy follows on the next save,
 * now under the new owner). Returns true when it did. Same user (token refresh, re-login): kept.
 */
export function noteCacheOwner(client: QueryClient, uid: string | null): boolean {
  const state = owners.get(client);
  if (!state) { owners.set(client, { owner: uid }); return false; }
  if (state.owner === uid) return false;
  state.owner = uid;
  client.clear();
  return true;
}

export function persistQueryCache(client: QueryClient) {
  if (typeof window === "undefined") return;
  const state = { owner: sessionOwner(window.localStorage) };
  owners.set(client, state);
  try {
    for (const old of OLD_KEYS) window.localStorage.removeItem(old);
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const saved = JSON.parse(raw) as { at: number; uid?: string | null; state: DehydratedState };
      // Restored only for the account that saved it (an anonymous store only for an anonymous visit).
      const sameOwner =
        saved && "uid" in saved && saved.uid === state.owner && state.owner !== AMBIGUOUS_OWNER;
      if (sameOwner && Date.now() - saved.at < MAX_AGE_MS && saved.state) {
        const queries = saved.state.queries ?? [];
        const retained = queries.filter((query) => query.queryKey[0] !== terminalKeys.all[0]);
        const state = { ...saved.state, queries: retained };
        // An account can lose admin without changing its ID. Discard private snapshots even for the same owner.
        if (retained.length !== queries.length)
          window.localStorage.setItem(KEY, JSON.stringify({ ...saved, state }));
        hydrate(client, state);
      } else window.localStorage.removeItem(KEY);
    }
  } catch { try { window.localStorage.removeItem(KEY); } catch { /* storage blocked */ } }
  // Another tab signed in as someone else, or signed out (the session key changed, or the whole
  // storage was cleared): this tab's cache belongs to the previous account.
  window.addEventListener("storage", (e) => {
    if (e.storageArea && e.storageArea !== window.localStorage) return;
    if (e.key !== null && !SESSION_KEY_RE.test(e.key)) return;
    noteCacheOwner(client, sessionOwner(window.localStorage));
  });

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
        if (
          q.state.status !== "success" ||
          q.queryKey[0] === "auth" ||
          q.queryKey[0] === terminalKeys.all[0] ||
          q.meta?.persist === false
        ) continue;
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
      if (state.owner === AMBIGUOUS_OWNER) { window.localStorage.removeItem(KEY); lastSaved = keys; return; }
      window.localStorage.setItem(KEY, `{"at":${Date.now()},"uid":${JSON.stringify(state.owner)},"state":{"mutations":[],"queries":[${kept.map((e) => e.json).join(",")}]}}`);
      lastSaved = keys;
    } catch { lastSaved = ""; try { window.localStorage.removeItem(KEY); } catch { /* storage blocked */ } }
  };
  client.getQueryCache().subscribe(() => { if (!timer) timer = setTimeout(save, 1500); });
  window.addEventListener("pagehide", () => { if (timer) { clearTimeout(timer); save(); } });
}
