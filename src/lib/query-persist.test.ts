import { describe, expect, it, beforeEach, vi } from "vitest";
import { dehydrate, QueryClient } from "@tanstack/react-query";
import { jsonCertainlyLongerThan, persistQueryCache } from "./query-persist";
import { terminalKeys } from "./pro-terminal-view";

describe("query cache persistence", () => {
  beforeEach(() => {
    try { window.localStorage.clear(); } catch { /* localStorage not available in test env */ }
  });
  it("restores saved data and never persists auth queries", async () => {
    const a = new QueryClient();
    persistQueryCache(a);
    a.setQueryData(["matches"], [{ id: 1 }]);
    a.setQueryData(["auth", "verified_user"], { id: "u" });
    a.setQueryData(["public_bot_stats_v3"], { won: 1 });
    window.dispatchEvent(new Event("pagehide"));
    await new Promise((r) => setTimeout(r, 1600));
    const b = new QueryClient();
    persistQueryCache(b);
    expect(b.getQueryData(["matches"])).toEqual([{ id: 1 }]);
    expect(b.getQueryData(["auth", "verified_user"])).toBeUndefined();
    // Server-rendered public pages must hydrate with what the server drew.
    expect(b.getQueryData(["public_bot_stats_v3"])).toBeUndefined();
  });
  it("serialises each value once and writes nothing when nothing changed (performance v2)", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const stringify = vi.spyOn(JSON, "stringify");
    const client = new QueryClient();
    persistQueryCache(client);
    const board = [{ id: 1 }], quotes = { m1: { ask: 0.5 } };
    client.setQueryData(["matches"], board);
    client.setQueryData(["cs2_polymarket_live"], quotes);
    const flush = () => window.dispatchEvent(new Event("pagehide"));
    const of = (data: unknown) => stringify.mock.calls.filter((c) => c[0] === data).length;
    flush();
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(of(board)).toBe(1);
    // An event that changes no data (an observer mounted, a refetch that answered the same
    // object) used to stringify and rewrite the whole cache again.
    client.setQueryData(["matches"], board);
    flush();
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(of(board)).toBe(1);
    // The odds stream changes one query: only that one is serialised again.
    const next = { m1: { ask: 0.52 } };
    client.setQueryData(["cs2_polymarket_live"], next);
    flush();
    expect(setItem).toHaveBeenCalledTimes(2);
    expect(of(board)).toBe(1);
    // (the cache keeps its own structurally shared copy of the new value)
    expect(of(client.getQueryData(["cs2_polymarket_live"]))).toBe(1);
    setItem.mockRestore(); stringify.mockRestore();
    // What was stored is still what a new tab restores.
    const restored = new QueryClient();
    persistQueryCache(restored);
    expect(restored.getQueryData(["matches"])).toEqual(board);
    expect(restored.getQueryData(["cs2_polymarket_live"])).toEqual(next);
    expect(restored.getQueryState(["matches"])?.fetchStatus).toBe("idle");
  });
  it("skips an oversized entry and a removed query, keeps the rest", () => {
    const client = new QueryClient();
    persistQueryCache(client);
    client.setQueryData(["small"], { ok: true });
    client.setQueryData(["huge"], "x".repeat(400_000));
    client.setQueryData(["gone"], { soon: "removed" });
    window.dispatchEvent(new Event("pagehide"));
    client.removeQueries({ queryKey: ["gone"] });
    window.dispatchEvent(new Event("pagehide"));
    const restored = new QueryClient();
    persistQueryCache(restored);
    expect(restored.getQueryData(["small"])).toEqual({ ok: true });
    expect(restored.getQueryData(["huge"])).toBeUndefined();
    expect(restored.getQueryData(["gone"])).toBeUndefined();
  });
  it("never serialises a value that is certainly over the limit, and the others exactly once (performance v2)", () => {
    const stringify = vi.spyOn(JSON, "stringify");
    const client = new QueryClient();
    persistQueryCache(client);
    // The Painel's dossiers: ~1,4 MB against the 350 KB limit of one entry.
    const dossiers = { insights: Object.fromEntries(Array.from({ length: 500 }, (_, i) => ["m" + i, { reason: "x".repeat(1000), evidence: [1, 2, 3] }])) };
    const board = [{ id: 1, name: 'a "quoted" name' }];
    client.setQueryData(["pregame_dossiers_2026", "ids"], dossiers);
    client.setQueryData(["matches", { tz: "America/Sao_Paulo" }], board);
    window.dispatchEvent(new Event("pagehide"));
    // handed to JSON.stringify alone, as `state.data` or inside the whole query
    const touches = (data: unknown) => stringify.mock.calls.filter((c) => {
      const v = c[0] as { data?: unknown; state?: { data?: unknown } } | null;
      return v === data || v?.data === data || v?.state?.data === data;
    }).length;
    expect(touches(dossiers)).toBe(0);
    expect(touches(board)).toBe(1);
    stringify.mockRestore();
    const restored = new QueryClient();
    persistQueryCache(restored);
    expect(restored.getQueryData(["matches", { tz: "America/Sao_Paulo" }])).toEqual(board);
    expect(restored.getQueryState(["matches", { tz: "America/Sao_Paulo" }])?.status).toBe("success");
    expect(restored.getQueryData(["pregame_dossiers_2026", "ids"])).toBeUndefined();
  });
  it("jsonCertainlyLongerThan is a lower bound: it never calls too big what the real text fits", () => {
    const cyclic: Record<string, unknown> = { name: "loop" }; cyclic["self"] = cyclic;
    const samples: unknown[] = [
      null, 0, -12.5, true, "", "abc", 'quo"te\n', "ção €", [], {}, [1, [2, [3]]], { a: undefined, b: () => 1, c: Symbol("s"), d: 1 },
      { when: new Date(0), list: [undefined, null, "x"] }, { nested: { deep: { text: "y".repeat(50) } } },
      Array.from({ length: 30 }, (_, i) => ({ id: i, name: "team " + i, odds: [1.5, 2.5] })),
      { toJSON: () => "s", hidden: "z".repeat(500) },
    ];
    for (const value of samples) {
      const real = JSON.stringify(value)?.length ?? 0;
      for (const limit of [0, 1, 2, 5, 10, 40, 100, 400, 2000]) {
        if (jsonCertainlyLongerThan(value, limit)) expect(real, JSON.stringify(value)?.slice(0, 40) + " @" + limit).toBeGreaterThan(limit);
      }
    }
    // and it does find the big ones without serialising them
    expect(jsonCertainlyLongerThan("x".repeat(400_000), 350_000)).toBe(true);
    expect(jsonCertainlyLongerThan({ rows: Array.from({ length: 1000 }, () => ({ text: "y".repeat(400) })) }, 350_000)).toBe(true);
    expect(jsonCertainlyLongerThan({ ok: true }, 350_000)).toBe(false);
    // a cycle cannot be saved either way: it ends (as "too big") instead of looping for ever
    expect(jsonCertainlyLongerThan(cyclic, 10_000)).toBe(true);
  });
  it("drops an expired or corrupt store", () => {
    window.localStorage.setItem("7x-query-cache-v2", "{not json");
    const c = new QueryClient();
    persistQueryCache(c);
    expect(window.localStorage.getItem("7x-query-cache-v2")).toBeNull();
  });
});

// Re-audit F08 (2026-11-14): the saved cache belongs to the account that saved it.
import { AMBIGUOUS_OWNER, noteCacheOwner, projectSessionKey, sessionOwner } from "./query-persist";
describe("the saved cache is bound to the signed-in account (re-audit F08)", () => {
  const SESSION = projectSessionKey() ?? "sb-test-auth-token";
  const signIn = (uid: string | null) => uid === null ? window.localStorage.removeItem(SESSION)
    : window.localStorage.setItem(SESSION, JSON.stringify({ access_token: "x", user: { id: uid } }));
  const saveAs = (uid: string | null, data: Record<string, unknown>) => {
    signIn(uid);
    const c = new QueryClient();
    persistQueryCache(c);
    for (const [k, v] of Object.entries(data)) c.setQueryData([k], v);
    window.dispatchEvent(new Event("pagehide"));
    return c;
  };
  const boot = () => { const c = new QueryClient(); persistQueryCache(c); return c; };
  beforeEach(() => {
    try { window.localStorage.clear(); } catch { /* localStorage not available in test env */ }
  });

  it("A's cache is never restored for B (A->B without an observed SIGNED_OUT)", () => {
    saveAs("user-a", { me: { id: "user-a" }, notifications: ["a1"], matches: [1] });
    signIn("user-b");
    const b = boot();
    expect(b.getQueryData(["me"])).toBeUndefined();
    expect(b.getQueryData(["notifications"])).toBeUndefined();
    expect(b.getQueryData(["matches"])).toBeUndefined();
    expect(window.localStorage.getItem("7x-query-cache-v3")).toBeNull();
  });
  it("the same account keeps its cache; a signed-out visit does not get it", () => {
    saveAs("user-a", { me: { id: "user-a" }, matches: [1] });
    expect(boot().getQueryData(["me"])).toEqual({ id: "user-a" });
    saveAs("user-a", { me: { id: "user-a" } });
    signIn(null);
    expect(boot().getQueryData(["me"])).toBeUndefined();
  });
  it("never saves private Terminal queries and removes old snapshots for the same session", () => {
    signIn("user-a");
    const saved = new QueryClient();
    saved.setQueryData(terminalKeys.wallets, [{ id: "private-wallet" }]);
    saved.setQueryData(["matches"], [1]);
    const cacheKey = "7x-query-cache-v3";
    window.localStorage.setItem(
      cacheKey,
      JSON.stringify({ at: Date.now(), uid: "user-a", state: dehydrate(saved) }),
    );

    const restored = boot();
    expect(restored.getQueryData(terminalKeys.wallets)).toBeUndefined();
    expect(restored.getQueryData(["matches"])).toEqual([1]);
    expect(window.localStorage.getItem(cacheKey)).not.toContain("private-wallet");

    restored.setQueryData(terminalKeys.trades, [{ id: "private-trade" }]);
    window.dispatchEvent(new Event("pagehide"));
    expect(restored.getQueryData(terminalKeys.trades)).toEqual([{ id: "private-trade" }]);
    expect(window.localStorage.getItem(cacheKey)).not.toContain("private-trade");
    expect(boot().getQueryData(terminalKeys.trades)).toBeUndefined();
  });
  it("an expired store is dropped even for its own account", () => {
    signIn("user-a");
    window.localStorage.setItem("7x-query-cache-v3", JSON.stringify({ at: Date.now() - 25 * 3600_000, uid: "user-a",
      state: { mutations: [], queries: [{ queryKey: ["me"], queryHash: '["me"]', state: { data: { id: "user-a" }, status: "success", dataUpdatedAt: 1 } }] } }));
    expect(boot().getQueryData(["me"])).toBeUndefined();
  });
  it("a store from before the owner was recorded (v2) is removed, never restored", () => {
    signIn("user-b");
    window.localStorage.setItem("7x-query-cache-v2", JSON.stringify({ at: Date.now(), state: { mutations: [],
      queries: [{ queryKey: ["me"], queryHash: '["me"]', state: { data: { id: "user-a" }, status: "success", dataUpdatedAt: 1 } }] } }));
    expect(boot().getQueryData(["me"])).toBeUndefined();
    expect(window.localStorage.getItem("7x-query-cache-v2")).toBeNull();
  });
  it("in memory: another user empties the cache first, the same user keeps it", () => {
    signIn("user-a");
    const c = boot();
    c.setQueryData(["notifications"], ["a1"]);
    expect(noteCacheOwner(c, "user-a")).toBe(false);
    expect(c.getQueryData(["notifications"])).toEqual(["a1"]);
    expect(noteCacheOwner(c, "user-b")).toBe(true);
    expect(c.getQueryData(["notifications"])).toBeUndefined();
    // what is saved next belongs to B
    c.setQueryData(["notifications"], ["b1"]);
    window.dispatchEvent(new Event("pagehide"));
    expect(JSON.parse(window.localStorage.getItem("7x-query-cache-v3")!).uid).toBe("user-b");
  });
  it("two tabs: a login as someone else in the other tab empties this tab's cache", () => {
    signIn("user-a");
    const tab = boot();
    tab.setQueryData(["notifications"], ["a1"]);
    signIn("user-b");
    window.dispatchEvent(new StorageEvent("storage", { key: SESSION, storageArea: window.localStorage }));
    expect(tab.getQueryData(["notifications"])).toBeUndefined();
    // an unrelated key changing in the other tab keeps the cache
    tab.setQueryData(["notifications"], ["b1"]);
    window.dispatchEvent(new StorageEvent("storage", { key: "7x-other", storageArea: window.localStorage }));
    expect(tab.getQueryData(["notifications"])).toEqual(["b1"]);
  });
  it("first paint: under B's session a store saved by A never mixes into B's server-drawn data", () => {
    saveAs("user-a", { painel_first: { owner: "user-a" } });
    signIn("user-b");
    const b = new QueryClient();
    b.setQueryData(["painel_first"], { owner: "user-b" }); // what B's first paint seeded
    persistQueryCache(b);
    expect(b.getQueryData(["painel_first"])).toEqual({ owner: "user-b" });
  });
  it("two sessions of different users without the project key: ambiguous, nothing restored or saved", () => {
    const s = window.localStorage;
    s.setItem("sb-one-auth-token", JSON.stringify({ user: { id: "user-a" } }));
    s.setItem("sb-two-auth-token", JSON.stringify({ user: { id: "user-b" } }));
    expect(sessionOwner(s, null)).toBe(AMBIGUOUS_OWNER);
    s.removeItem("sb-two-auth-token");
    expect(sessionOwner(s, null)).toBe("user-a");
    expect(sessionOwner(s, "sb-missing-auth-token")).toBeNull();
  });
});
