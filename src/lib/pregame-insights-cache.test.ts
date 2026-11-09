import { describe, expect, it } from "vitest";
import { cacheableJson, INSIGHT_CACHE_MS, mergeInsights } from "./pregame-insights.functions";

describe("shared dossier cache", () => {
  it("caches only values JSON keeps intact", () => {
    expect(cacheableJson({ insights: { a: { p: 0.6, at: "2026-11-09T10:00:00Z" } } })).toContain("0.6");
    expect(cacheableJson({ p: Number.NaN })).toBeNull();
    expect(cacheableJson({ p: Infinity })).toBeNull();
    expect(cacheableJson({ m: new Map() })).toBeNull();
  });
  it("merges cached fixtures with freshly computed ones into the same shape", () => {
    const cached = { rows: new Map<string, { insight: unknown; historicGamesUsed: number }>([
      ["a", { insight: { p: 0.6 }, historicGamesUsed: 900 }],
      ["b", { insight: null, historicGamesUsed: 900 }],                 // computed earlier, no insight
    ]), oldest: "2026-11-09T10:00:00.000Z" };
    const computed: any = { insights: { c: { p: 0.7 } }, updatedAt: "2026-11-09T10:00:30.000Z", historicGamesUsed: 901 };
    const r: any = mergeInsights(cached, computed);
    expect(Object.keys(r.insights).sort()).toEqual(["a", "c"]);
    expect(r.historicGamesUsed).toBe(901);
    expect(r.updatedAt).toBe("2026-11-09T10:00:00.000Z");            // oldest piece of the answer
    const onlyCached: any = mergeInsights(cached, null);
    expect(Object.keys(onlyCached.insights)).toEqual(["a"]);
    expect(onlyCached.historicGamesUsed).toBe(900);
  });
  it("keeps dossiers as long as the Painel refetch interval (180 s)", () => {
    expect(INSIGHT_CACHE_MS).toBe(180_000);
  });
});
