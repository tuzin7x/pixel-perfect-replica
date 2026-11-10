import { describe, expect, it, beforeEach, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { jsonCertainlyLongerThan, persistQueryCache } from "./query-persist";

describe("query cache persistence", () => {
  beforeEach(() => window.localStorage.clear());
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
