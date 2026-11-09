import { describe, expect, it } from "vitest";
import { lastRostersMapsAt, managedFullRotation } from "./sync-rotation";

const NOW = Date.parse("2026-11-05T12:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();

describe("managedFullRotation", () => {
  it("refreshes the schedule first when it is missing or older than 25 min", () => {
    expect(managedFullRotation({ now: NOW, lastFullOkAt: null, lastHistoryAt: null, historyExhausted: false })).toBe("full");
    expect(managedFullRotation({ now: NOW, lastFullOkAt: ago(26), lastHistoryAt: null, historyExhausted: false, lastRostersAt: ago(20) })).toBe("full");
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
  it("keeps rosters (Liquipedia maps/LAN) at least hourly: priority at 40 min, over a < 40-min-old schedule at 55 min", () => {
    // Archive older, but the last Liquipedia collection is 45 min old: rosters first.
    expect(managedFullRotation({ now: NOW, lastFullOkAt: ago(14), lastHistoryAt: ago(50), historyExhausted: false,
      lastRostersAt: ago(45), lastRostersMapsAt: ago(45) })).toBe("rosters");
    // A recent rosters run whose Liquipedia step did not run does not count.
    expect(managedFullRotation({ now: NOW, lastFullOkAt: ago(14), lastHistoryAt: ago(50), historyExhausted: false,
      lastRostersAt: ago(15), lastRostersMapsAt: ago(70) })).toBe("rosters");
    // 55+ min without Liquipedia: rosters even when the schedule is 30 min old...
    expect(managedFullRotation({ now: NOW, lastFullOkAt: ago(30), lastHistoryAt: ago(20), historyExhausted: false,
      lastRostersAt: ago(60), lastRostersMapsAt: ago(60) })).toBe("rosters");
    // ...but never when the schedule is 40+ min old, and never twice within 10 min.
    expect(managedFullRotation({ now: NOW, lastFullOkAt: ago(41), lastHistoryAt: ago(20), historyExhausted: false,
      lastRostersAt: ago(60), lastRostersMapsAt: ago(60) })).toBe("full");
    expect(managedFullRotation({ now: NOW, lastFullOkAt: ago(30), lastHistoryAt: ago(20), historyExhausted: false,
      lastRostersAt: ago(5), lastRostersMapsAt: ago(90) })).toBe("full");
    // Fresh collection: the old alternation applies.
    expect(managedFullRotation({ now: NOW, lastFullOkAt: ago(14), lastHistoryAt: ago(50), historyExhausted: false,
      lastRostersAt: ago(30), lastRostersMapsAt: ago(30) })).toBe("history_cs2");
  });
});

describe("lastRostersMapsAt", () => {
  it("returns the newest rosters run whose Liquipedia step made requests, else null", () => {
    expect(lastRostersMapsAt([
      { started_at: ago(5), details: { liquipediaMaps: { requests: 0, status: "skipped" } } },
      { started_at: ago(20), details: {} },
      { started_at: ago(65), details: { liquipediaMaps: { requests: 4 } } },
    ])).toBe(ago(65));
    expect(lastRostersMapsAt([{ started_at: ago(5), details: null }])).toBeNull();
    expect(lastRostersMapsAt([])).toBeNull();
  });
});
