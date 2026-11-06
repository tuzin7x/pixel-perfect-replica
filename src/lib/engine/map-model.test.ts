import { describe, expect, it } from "vitest";
import { MapModel, winAtLeast } from "./map-model";

const POOL = ["Mirage", "Nuke", "Inferno", "Ancient", "Anubis", "Dust II", "Cache"];
const t0 = Date.parse("2026-06-01T00:00:00Z");

describe("map model", () => {
  it("computes 'at least k wins' exactly", () => {
    expect(winAtLeast([0.5, 0.5, 0.5], 2)).toBeCloseTo(0.5);
    expect(winAtLeast([0.6], 1)).toBeCloseTo(0.6);
    expect(winAtLeast([1, 1, 0], 2)).toBeCloseTo(1);
  });
  it("is symmetric and 50% for unknown teams", () => {
    const m = new MapModel();
    expect(m.seriesWin("a", "b", "BO3", t0, POOL)).toBeCloseTo(0.5, 5);
  });
  it("learns map-specific strength and amplifies edges in longer series", () => {
    const m = new MapModel();
    for (let i = 0; i < 30; i++) m.update({ at: t0 + i * 86400_000, a: "a", b: "b", map: "Nuke", aWon: true });
    for (let i = 0; i < 30; i++) m.update({ at: t0 + (40 + i) * 86400_000, a: "a", b: "b", map: "Mirage", aWon: i % 2 === 0 });
    expect(m.mapWin("a", "b", "Nuke")).toBeGreaterThan(m.mapWin("a", "b", "Mirage"));
    const at = t0 + 100 * 86400_000;
    const bo1 = m.seriesWin("a", "b", "BO1", at, POOL), bo3 = m.seriesWin("a", "b", "BO3", at, POOL);
    expect(bo1).toBeGreaterThan(0.5);
    expect(bo3).toBeGreaterThan(bo1);
  });
  it("only uses plays before the forecast time for the pool", () => {
    const m = new MapModel();
    m.update({ at: t0, a: "a", b: "b", map: "Nuke", aWon: true });
    const before = m.mapPool("a", "b", t0 - 1, POOL), after = m.mapPool("a", "b", t0 + 1, POOL);
    expect(before.get("Nuke")).toBeCloseTo(1 / POOL.length);
    expect(after.get("Nuke")!).toBeGreaterThan(1 / POOL.length);
  });
});

import { mapShadowForecasts } from "./map-model";
describe("map shadow forecasts", () => {
  it("embargoes the last 24h and requires map coverage for both teams", () => {
    const now = Date.parse("2026-11-06T12:00:00Z");
    const g = (h: number, a: string, b: string, aWon: boolean) => ({ at: now - h * 3600_000, a, b, map: "Nuke", aWon });
    const games = [...Array.from({ length: 8 }, (_, i) => g(100 + i, "x", "y", true)), g(2, "x", "y", false)];
    const out = mapShadowForecasts(games, [{ id: "m", at: now + 3600_000, format: "BO3", keyA: "x", keyB: "y" },
      { id: "n", at: now + 3600_000, format: "BO3", keyA: "x", keyB: "z" }], now);
    expect(out.map((r) => r.id)).toEqual(["m"]);
    expect(out[0]!.p).toBeGreaterThan(0.5);
    expect(out[0]!.mapsA).toBe(8); // the game 2h ago is inside the 24h embargo
  });
});

import { SHADOW_MAP } from "./map-model";
import { SHADOW_MAP_VERSION } from "./shadow-forecast";
describe("map shadow version", () => {
  it("is registered among the shadow challengers under the same string", () => {
    expect(SHADOW_MAP_VERSION).toBe(SHADOW_MAP);
  });
});
