import { describe, expect, it } from "vitest";
import { managedFullRotation } from "./sync-rotation";

const NOW = Date.parse("2026-11-05T12:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();

describe("managedFullRotation", () => {
  it("refreshes the schedule first when it is missing or older than 25 min", () => {
    expect(managedFullRotation({ now: NOW, lastFullOkAt: null, lastHistoryAt: null, historyExhausted: false })).toBe("full");
    expect(managedFullRotation({ now: NOW, lastFullOkAt: ago(26), lastHistoryAt: null, historyExhausted: false })).toBe("full");
  });
  it("alternates to the archive when the schedule is fresh", () => {
    expect(managedFullRotation({ now: NOW, lastFullOkAt: ago(14), lastHistoryAt: ago(30), historyExhausted: false, lastRostersAt: ago(12) })).toBe("history_cs2");
    expect(managedFullRotation({ now: NOW, lastFullOkAt: ago(14), lastHistoryAt: null, historyExhausted: false, lastRostersAt: ago(20) })).toBe("history_cs2");
  });
  it("never runs the archive twice within 10 min, nor after it is complete", () => {
    expect(managedFullRotation({ now: NOW, lastFullOkAt: ago(5), lastHistoryAt: ago(4), historyExhausted: false, lastRostersAt: ago(3) })).toBe("full");
    expect(managedFullRotation({ now: NOW, lastFullOkAt: ago(5), lastHistoryAt: ago(60), historyExhausted: true, lastRostersAt: ago(2) })).toBe("full");
  });
  it("alternates archive and kickoff rosters, oldest first; rosters keep running after the archive ends", () => {
    expect(managedFullRotation({ now: NOW, lastFullOkAt: ago(5), lastHistoryAt: ago(20), historyExhausted: false, lastRostersAt: ago(40) })).toBe("rosters");
    expect(managedFullRotation({ now: NOW, lastFullOkAt: ago(5), lastHistoryAt: ago(40), historyExhausted: false, lastRostersAt: ago(20) })).toBe("history_cs2");
    expect(managedFullRotation({ now: NOW, lastFullOkAt: ago(5), lastHistoryAt: null, historyExhausted: false, lastRostersAt: null })).toBe("rosters");
    expect(managedFullRotation({ now: NOW, lastFullOkAt: ago(5), lastHistoryAt: ago(60), historyExhausted: true, lastRostersAt: ago(30) })).toBe("rosters");
  });
});
