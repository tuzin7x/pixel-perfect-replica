import { describe, expect, it } from "vitest";
import { liveSeriesEnded, mapsToWin } from "./live-end";

describe("live series end (owner 2026-11-26)", () => {
  it("maps needed by the format", () => {
    expect(mapsToWin("bo1")).toBe(1);
    expect(mapsToWin("BO3")).toBe(2);
    expect(mapsToWin("bo5")).toBe(3);
    expect(mapsToWin(null)).toBeNull();
  });
  it("ends when a side has the maps or the source says so", () => {
    expect(liveSeriesEnded("bo3", [1, 2])).toBe(true);
    expect(liveSeriesEnded("bo3", [1, 1])).toBe(false);
    expect(liveSeriesEnded("bo5", [2, 2])).toBe(false);
    expect(liveSeriesEnded("bo5", [3, 0])).toBe(true);
    expect(liveSeriesEnded(null, [5, 0])).toBe(false);
    expect(liveSeriesEnded("bo3", null, true)).toBe(true);
  });
});
