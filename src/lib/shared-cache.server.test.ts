import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearSharedMemoryCache, sharedCached, SHARED_CACHE_MAX_BYTES } from "./shared-cache.server";
import { cacheableJson } from "./cacheable-json";

type Row = { key: string; payload: unknown; computed_at: string };

/** Minimal PostgREST double for `shared_cache` (select ... eq ... gt ... limit, upsert). */
function fakeDb(rows: Row[] = [], opts: { failRead?: boolean; failWrite?: boolean } = {}) {
  const calls = { reads: 0, writes: 0 };
  const db = {
    calls,
    from(table: string) {
      expect(table).toBe("shared_cache");
      const filters: Array<(r: Row) => boolean> = [];
      const q: any = {
        select: () => q,
        eq: (k: keyof Row, v: string) => { filters.push((r) => r[k] === v); return q; },
        gt: (k: keyof Row, v: string) => { filters.push((r) => String(r[k]) > v); return q; },
        limit: async () => {
          calls.reads++;
          if (opts.failRead) throw new Error("db down");
          return { data: rows.filter((r) => filters.every((f) => f(r))), error: null };
        },
        upsert: async (row: Row) => {
          calls.writes++;
          if (opts.failWrite) return { error: { message: "nope" } };
          const i = rows.findIndex((r) => r.key === row.key);
          if (i >= 0) rows[i] = row; else rows.push(row);
          return { error: null };
        },
      };
      return q;
    },
  };
  return db;
}

beforeEach(() => clearSharedMemoryCache());

describe("sharedCached", () => {
  it("computes once, then serves the memory level within the TTL", async () => {
    let t = 1_000_000;
    const db = fakeDb();
    const compute = vi.fn(async () => ({ n: 1 }));
    const o = { ttlMs: 60_000, db, now: () => t, waitUntil: null };
    expect(await sharedCached("k", o, compute)).toEqual({ n: 1 });
    t += 59_000;
    expect(await sharedCached("k", o, compute)).toEqual({ n: 1 });
    expect(compute).toHaveBeenCalledTimes(1);
    expect(db.calls.writes).toBe(1);
    t += 2_000; // expired in memory; the table row is also older than the TTL
    await sharedCached("k", o, compute);
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it("dedupes concurrent callers of the same key", async () => {
    const db = fakeDb();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const compute = vi.fn(async () => { await gate; return [1, 2]; });
    const o = { ttlMs: 60_000, db, waitUntil: null };
    const a = sharedCached("d", o, compute), b = sharedCached("d", o, compute);
    release();
    expect(await a).toEqual([1, 2]);
    expect(await b).toEqual([1, 2]);
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it("serves another isolate's fresh table row without computing, keeping its age", async () => {
    let t = Date.parse("2026-11-09T12:00:00Z");
    const db = fakeDb([{ key: "x", payload: { v: 7 }, computed_at: "2026-11-09T11:59:30.000Z" }]);
    const compute = vi.fn(async () => ({ v: 8 }));
    const o = { ttlMs: 60_000, db, now: () => t, waitUntil: null };
    expect(await sharedCached("x", o, compute)).toEqual({ v: 7 });
    expect(compute).not.toHaveBeenCalled();
    t += 31_000; // 61 s after the row was computed: stale in memory too
    expect(await sharedCached("x", o, compute)).toEqual({ v: 8 });
  });

  it("never writes a payload above the size cap or one JSON would change", async () => {
    const db = fakeDb();
    const big = "x".repeat(SHARED_CACHE_MAX_BYTES + 1);
    await sharedCached("big", { ttlMs: 60_000, db, waitUntil: null }, async () => ({ big }));
    await sharedCached("nan", { ttlMs: 60_000, db, waitUntil: null }, async () => ({ p: Number.NaN }));
    expect(db.calls.writes).toBe(0);
  });

  it("falls back to computing when the table fails, and never caches an error", async () => {
    const db = fakeDb([], { failRead: true, failWrite: true });
    const o = { ttlMs: 60_000, db, waitUntil: null };
    expect(await sharedCached("f", o, async () => 3)).toBe(3);
    const boom = vi.fn(async () => { throw new Error("x"); });
    await expect(sharedCached("e", o, boom)).rejects.toThrow("x");
    await expect(sharedCached("e", o, boom)).rejects.toThrow("x");
    expect(boom).toHaveBeenCalledTimes(2);
  });

  it("hands the table write to waitUntil when a Worker context exists", async () => {
    const db = fakeDb();
    const pending: Promise<unknown>[] = [];
    await sharedCached("w", { ttlMs: 60_000, db, waitUntil: (p) => { pending.push(p); } }, async () => 1);
    expect(pending).toHaveLength(1);
    await Promise.all(pending);
    expect(db.calls.writes).toBe(1);
  });

  it("computes directly when the service client throws on every access (no key)", async () => {
    const broken = new Proxy({}, { get() { throw new Error("Missing Supabase environment variable(s)"); } });
    expect(await sharedCached("p", { ttlMs: 60_000, db: broken, waitUntil: null }, async () => ({ ok: 1 }))).toEqual({ ok: 1 });
  });

  it("memoryOnly never touches the table", async () => {
    const db = fakeDb();
    await sharedCached("m", { ttlMs: 60_000, db, memoryOnly: true, waitUntil: null }, async () => 1);
    expect(db.calls.reads + db.calls.writes).toBe(0);
  });
});

describe("cacheableJson", () => {
  it("refuses values a JSON round trip would change", () => {
    expect(cacheableJson({ a: 1, b: "x", c: [null, true] })).toBe('{"a":1,"b":"x","c":[null,true]}');
    expect(cacheableJson({ p: Infinity })).toBeNull();
    expect(cacheableJson({ m: new Map() })).toBeNull();
    expect(cacheableJson({ d: new Date(0) })).toBeNull();
    expect(cacheableJson({ n: BigInt(1) })).toBeNull();
  });
});

describe("sharedCached stale-while-revalidate", () => {
  it("serves a stale payload at once and refreshes it in the background", async () => {
    let t = 1_000_000;
    const db = fakeDb();
    let n = 0;
    const compute = vi.fn(async () => ({ n: ++n }));
    const bg: Promise<unknown>[] = [];
    const o = { ttlMs: 60_000, staleMs: 600_000, db, now: () => t, waitUntil: (p: Promise<unknown>) => { bg.push(p); } };
    expect(await sharedCached("k", o, compute)).toEqual({ n: 1 });
    await Promise.all(bg);
    t += 120_000; // past the TTL, inside the stale window
    expect(await sharedCached("k", o, compute)).toEqual({ n: 1 }); // no wait for the computation
    await Promise.all(bg);
    expect(compute).toHaveBeenCalledTimes(2);
    expect(await sharedCached("k", o, compute)).toEqual({ n: 2 }); // the refreshed payload
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it("a cold isolate serves the stale table row and refreshes; past the window it computes", async () => {
    let t = 1_000_000;
    const rows: Row[] = [{ key: "k", payload: { n: 7 }, computed_at: new Date(t - 300_000).toISOString() }];
    const db = fakeDb(rows);
    const compute = vi.fn(async () => ({ n: 8 }));
    const bg: Promise<unknown>[] = [];
    const o = { ttlMs: 60_000, staleMs: 600_000, db, now: () => t, waitUntil: (p: Promise<unknown>) => { bg.push(p); } };
    expect(await sharedCached("k", o, compute)).toEqual({ n: 7 });
    await Promise.all(bg);
    expect(rows[0]!.payload).toEqual({ n: 8 });
    clearSharedMemoryCache();
    t += 3_600_000; // older than ttl + stale: never served
    const fresh = vi.fn(async () => ({ n: 9 }));
    expect(await sharedCached("k", o, fresh)).toEqual({ n: 9 });
  });

  it("without staleMs an expired payload is never served, and a failed refresh keeps the stale one", async () => {
    let t = 1_000_000;
    const db = fakeDb();
    const first = vi.fn(async () => ({ n: 1 }));
    await sharedCached("a", { ttlMs: 60_000, db, now: () => t, waitUntil: null }, first);
    t += 120_000;
    expect(await sharedCached("a", { ttlMs: 60_000, db, now: () => t, waitUntil: null }, async () => ({ n: 2 }))).toEqual({ n: 2 });
    const bg: Promise<unknown>[] = [];
    const o = { ttlMs: 60_000, staleMs: 600_000, db, now: () => t, waitUntil: (p: Promise<unknown>) => { bg.push(p); } };
    await sharedCached("b", o, async () => ({ n: 1 }));
    t += 120_000;
    expect(await sharedCached("b", o, async () => { throw new Error("db down"); })).toEqual({ n: 1 });
    await Promise.all(bg);
    expect(await sharedCached("b", o, async () => ({ n: 3 }))).toEqual({ n: 1 }); // still stale, retried in background
  });
});

