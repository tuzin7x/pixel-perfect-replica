import { cacheableJson, jsonBytes } from "@/lib/cacheable-json";

/**
 * Cache shared by every Worker isolate for server payloads that are IDENTICAL
 * for every viewer allowed to call the function (performance review round 2,
 * 2026-11-09). Two levels:
 *  1. per-isolate memory (Map, TTL, in-flight dedupe: concurrent callers of the
 *     same key share one computation);
 *  2. table `public.shared_cache` (migration 0120; service role only), so a cold
 *     isolate reuses the payload another isolate computed.
 *
 * Safety contract (AGENTS.md, "Client speed" / "Pregame dossiers"): call it only
 * AFTER the caller is authenticated (or for data already public), and only for a
 * payload that does not depend on who asks. Anything viewer-specific (e.g. the
 * admin flag) must be part of the key. Never cache an input that chooses a
 * side, a tier or a gate.
 *
 * Bounded for the small database: a payload whose JSON exceeds
 * `SHARED_CACHE_MAX_BYTES` (or does not survive a JSON round trip) is kept in
 * memory only and never written. The table write runs in `waitUntil` (awaited
 * only without a Worker context, e.g. local dev). Any table failure means "not
 * cached": the value is computed directly. A computation error is never cached.
 */
export const SHARED_CACHE_MAX_BYTES = 512 * 1024;
const MEMORY_MAX_KEYS = 300;
const KEY_MAX = 200;

type Entry = { at: number; value: unknown };
const memory = new Map<string, Entry>();
const inflight = new Map<string, Promise<unknown>>();

export type SharedCacheOptions = {
  /** Freshness of the payload, counted from the moment it was COMPUTED (also for table hits). */
  ttlMs: number;
  /** Stale-while-revalidate (performance v1, 2026-11-10): a payload older than `ttlMs` but
   * younger than `ttlMs + staleMs` is returned at once and recomputed in the background
   * (`waitUntil`), so a visit after a quiet period no longer waits for the computation.
   * Only for display aggregates; default 0 = never serve a stale payload. */
  staleMs?: number;
  /** Skip the table level (key space not bounded, or payload never shared). */
  memoryOnly?: boolean;
  /** Tests: service-role client and clock. */
  db?: unknown;
  now?: () => number;
  waitUntil?: ((p: Promise<unknown>) => void) | null;
};

export type SharedCacheStats = { memoryHits: number; tableHits: number; computed: number; writes: number; skippedLarge: number; staleServed: number };
export const sharedCacheStats: SharedCacheStats = { memoryHits: 0, tableHits: 0, computed: 0, writes: 0, skippedLarge: 0, staleServed: 0 };

/** Test helper: forget the per-isolate level. */
export function clearSharedMemoryCache() { memory.clear(); inflight.clear(); refreshing.clear(); }

export async function sharedCached<T>(key: string, opts: SharedCacheOptions, compute: () => Promise<T>): Promise<T> {
  if (!key || key.length > KEY_MAX) return compute();
  const now = opts.now ?? Date.now;
  const stale = Math.max(0, opts.staleMs ?? 0);
  const hit = memory.get(key);
  if (hit && now() - hit.at < opts.ttlMs) { sharedCacheStats.memoryHits++; return hit.value as T; }
  if (hit && now() - hit.at < opts.ttlMs + stale) {
    sharedCacheStats.staleServed++;
    void refreshInBackground(key, opts, compute);
    return hit.value as T;
  }
  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;
  const run = (async (): Promise<T> => {
    const admin = opts.memoryOnly ? null : await adminDb(opts.db);
    const db = admin?.db ?? null;
    if (db) {
      const row = await readRow(db, key, now() - opts.ttlMs - stale);
      if (row) {
        remember(key, row.at, row.value);
        if (now() - row.at < opts.ttlMs) sharedCacheStats.tableHits++;
        else { sharedCacheStats.staleServed++; void refreshInBackground(key, opts, compute, db); }
        return row.value as T;
      }
    }
    return computeAndStore(key, opts, compute, db);
  })().finally(() => inflight.delete(key));
  inflight.set(key, run);
  return run;
}

async function computeAndStore<T>(key: string, opts: SharedCacheOptions, compute: () => Promise<T>, db: any): Promise<T> {
  const now = opts.now ?? Date.now;
  const value = await compute();
  sharedCacheStats.computed++;
  const at = now();
  remember(key, at, value);
  if (db) {
    const body = cacheableJson(value);
    if (body !== null && jsonBytes(body) <= SHARED_CACHE_MAX_BYTES) {
      const write = writeRow(db, key, body, at);
      const waitUntil = opts.waitUntil !== undefined ? opts.waitUntil : await responseWaitUntil();
      if (waitUntil) waitUntil(write); else await write;
    } else sharedCacheStats.skippedLarge++;
  }
  return value;
}

/** One background recomputation per key and isolate; a failure keeps the stale payload. */
const refreshing = new Map<string, Promise<void>>();
async function refreshInBackground<T>(key: string, opts: SharedCacheOptions, compute: () => Promise<T>, knownDb?: any): Promise<void> {
  if (refreshing.has(key)) return;
  const work = (async () => {
    try {
      const db = knownDb ?? (opts.memoryOnly ? null : (await adminDb(opts.db))?.db ?? null);
      await computeAndStore(key, opts, compute, db);
    } catch { /* keep serving the stale payload; the next expiry tries again */ }
  })().finally(() => refreshing.delete(key));
  refreshing.set(key, work);
  const waitUntil = opts.waitUntil !== undefined ? opts.waitUntil : await responseWaitUntil();
  if (waitUntil) waitUntil(work);
}

function remember(key: string, at: number, value: unknown) {
  memory.set(key, { at, value });
  if (memory.size > MEMORY_MAX_KEYS) {
    let oldest: string | null = null, oldestAt = Infinity;
    for (const [k, e] of memory) if (e.at < oldestAt) { oldest = k; oldestAt = e.at; }
    if (oldest !== null) memory.delete(oldest);
  }
}

/** Service-role client, boxed: the client is a Proxy that throws on any property
 * access when the service key is missing (local dev), and resolving a promise with
 * it reads `.then`. No usable client = memory level only. */
async function adminDb(injected: unknown): Promise<{ db: any } | null> {
  if (injected) return { db: injected };
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return typeof (supabaseAdmin as any).from === "function" ? { db: supabaseAdmin } : null;
  } catch { return null; }
}

/** Fresh row (computed after `freshAfter`), else null. Any failure = not cached. */
async function readRow(db: any, key: string, freshAfter: number): Promise<{ at: number; value: unknown } | null> {
  try {
    const { data, error } = await db.from("shared_cache").select("payload,computed_at")
      .eq("key", key).gt("computed_at", new Date(freshAfter).toISOString()).limit(1);
    if (error || !Array.isArray(data) || !data[0]) return null;
    const at = Date.parse(data[0].computed_at);
    if (!Number.isFinite(at) || data[0].payload === undefined || data[0].payload === null) return null;
    return { at, value: data[0].payload };
  } catch { return null; }
}

async function writeRow(db: any, key: string, body: string, at: number): Promise<void> {
  try {
    const { error } = await db.from("shared_cache")
      .upsert({ key, payload: JSON.parse(body), computed_at: new Date(at).toISOString() }, { onConflict: "key" });
    if (!error) sharedCacheStats.writes++;
  } catch { /* best effort */ }
}

/** waitUntil of the current Worker request (ALS store, else the Nitro request). */
export async function responseWaitUntil(): Promise<((p: Promise<unknown>) => void) | null> {
  try {
    const { currentWaitUntil } = await import("@/lib/worker-context");
    let request: unknown;
    try { request = (await import("@tanstack/react-start/server")).getRequest(); } catch { request = undefined; }
    return currentWaitUntil(request);
  } catch { return null; }
}
