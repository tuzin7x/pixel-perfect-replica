import { describe, expect, it } from "vitest";
import { MapModelV2, MAP_MODEL_V2_PARAMS, liveSeriesWin, marginMultiplier, orderedScores, vetoSteps } from "./map-model-v2";

const POOL = ["Ancient", "Anubis", "Cache", "Dust II", "Inferno", "Mirage", "Nuke"];
const t0 = Date.parse("2026-06-01T00:00:00Z");
describe("map model v2", () => {
  it("uses the real CS2 veto order", () => {
    expect(vetoSteps("BO3").map((s) => s.kind)).toEqual(["ban", "ban", "pick", "pick", "ban", "ban"]);
    expect(vetoSteps("BO1").every((s) => s.kind === "ban")).toBe(true);
    expect(vetoSteps("BO5").filter((s) => s.kind === "pick")).toHaveLength(4);
  });
  it("weights blowouts above close maps", () => {
    expect(marginMultiplier(13, 3, 0, 1)).toBeGreaterThan(marginMultiplier(13, 11, 0, 1));
    expect(marginMultiplier(13, 3, 0, 0)).toBe(1);
  });
  it("gives an exact, normalised score distribution", () => {
    const s = orderedScores([0.6, 0.6, 0.6], 2);
    expect(s.reduce((t, x) => t + x.p, 0)).toBeCloseTo(1);
    expect(s.find((x) => x.a === 2 && x.b === 0)!.p).toBeCloseTo(0.36);
  });
  it("is 50% for unknown teams and the veto outcomes sum to 1", () => {
    const m = new MapModelV2();
    expect(m.seriesWin("a", "b", "BO3", t0, POOL)).toBeCloseTo(0.5, 5);
    expect(m.vetoOutcomes("a", "b", "BO3", t0, POOL).reduce((s, v) => s + v.p, 0)).toBeCloseTo(1, 6);
    expect(m.vetoOutcomes("a", "b", "BO3", t0, POOL).every((v) => v.maps.length === 3)).toBe(true);
  });
  it("prefers a team's comfort map and favours the stronger side", () => {
    const m = new MapModelV2({ ...MAP_MODEL_V2_PARAMS, comfort: 1, edge: 1 });
    for (let i = 0; i < 20; i++) m.update({ at: t0 + i * 86400_000, a: "a", b: "c" + i, map: "Nuke", aWon: true, roundsA: 13, roundsB: 5 });
    const at = t0 + 40 * 86400_000;
    const nuke = m.vetoOutcomes("a", "b", "BO1", at, POOL).filter((v) => v.maps[0] === "Nuke").reduce((s, v) => s + v.p, 0);
    expect(nuke).toBeGreaterThan(1 / 7);
    expect(m.seriesWin("a", "b", "BO3", at, POOL)).toBeGreaterThan(0.5);
  });
  it("computes the live series probability from the current map score", () => {
    expect(liveSeriesWin(1, 0, 2, [0.5, 0.5])).toBeCloseTo(0.75);
    expect(liveSeriesWin(2, 0, 2, [])).toBe(1);
  });
});

import { SHADOW_MAP_V2, mapV2ShadowForecasts } from "./map-model-v2";
import { SHADOW_MAP_V2_VERSION, SHADOW_CHALLENGERS } from "./shadow-forecast";
describe("map v2 shadow", () => {
  it("is registered in the challenger queue under the same string", () => {
    expect(SHADOW_MAP_V2_VERSION).toBe(SHADOW_MAP_V2);
    expect(SHADOW_CHALLENGERS).toContain(SHADOW_MAP_V2);
  });
  it("embargoes 24h, requires coverage and returns a normalised score distribution", () => {
    const now = Date.parse("2026-11-06T12:00:00Z");
    const g = (h: number, aWon: boolean) => ({ at: now - h * 3600_000, a: "x", b: "y", map: "Nuke", aWon, roundsA: aWon ? 13 : 4, roundsB: aWon ? 4 : 13 });
    const out = mapV2ShadowForecasts([...Array.from({ length: 8 }, (_, i) => g(100 + i, true)), g(2, false)],
      [{ id: "m", at: now + 3600_000, format: "BO3", keyA: "x", keyB: "y" }, { id: "n", at: now + 3600_000, format: "BO3", keyA: "x", keyB: "z" }], now);
    expect(out.map((r) => r.id)).toEqual(["m"]);
    expect(out[0]!.mapsA).toBe(8);
    expect(out[0]!.p).toBeGreaterThan(0.5);
    expect(out[0]!.scores.reduce((s, x) => s + x.p, 0)).toBeCloseTo(1, 4);
  });
});
