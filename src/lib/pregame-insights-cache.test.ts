import { describe, expect, it } from "vitest";
import { cacheableJson } from "./pregame-insights.functions";

describe("shared dossier cache", () => {
  it("caches only values JSON keeps intact", () => {
    expect(cacheableJson({ insights: { a: { p: 0.6, at: "2026-11-09T10:00:00Z" } } })).toContain("0.6");
    expect(cacheableJson({ p: Number.NaN })).toBeNull();
    expect(cacheableJson({ p: Infinity })).toBeNull();
    expect(cacheableJson({ m: new Map() })).toBeNull();
  });
});
