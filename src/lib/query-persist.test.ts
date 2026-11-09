import { describe, expect, it, beforeEach } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { persistQueryCache } from "./query-persist";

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
  it("drops an expired or corrupt store", () => {
    window.localStorage.setItem("7x-query-cache-v2", "{not json");
    const c = new QueryClient();
    persistQueryCache(c);
    expect(window.localStorage.getItem("7x-query-cache-v2")).toBeNull();
  });
});
