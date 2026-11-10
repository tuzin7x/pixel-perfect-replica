/**
 * The per-tick memo of the schedule-board rules (performance v2, 2026-11-10): the Painel asks
 * "visible? which section?" once per fixture per 15-s tick instead of on every render. It must
 * never change an answer.
 */
import { describe, expect, it, vi } from "vitest";
import { perTickCache } from "./per-tick-cache";
import { boardBucket } from "./schedule-board";

describe("perTickCache", () => {
  it("asks the rule once per row per tick and returns exactly what the rule returns", () => {
    const rule = vi.fn((row: { v: number }, now: number) => row.v + now);
    const cached = perTickCache(rule);
    const a = { v: 1 }, b = { v: 2 };
    expect(cached(a, 100)).toBe(101);
    expect(cached(a, 100)).toBe(101);
    expect(cached(b, 100)).toBe(102);
    expect(rule).toHaveBeenCalledTimes(2);
    // a new tick asks again
    expect(cached(a, 115)).toBe(116);
    expect(rule).toHaveBeenCalledTimes(3);
    // going back to an older `now` is a different tick too: nothing stale is ever served
    expect(cached(a, 100)).toBe(101);
    expect(rule).toHaveBeenCalledTimes(4);
  });

  it("keeps falsy answers (false, null, 0) instead of asking again", () => {
    const rule = vi.fn((_: object, __: number): boolean | null => false);
    const cached = perTickCache(rule);
    const row = {};
    expect(cached(row, 1)).toBe(false);
    expect(cached(row, 1)).toBe(false);
    expect(rule).toHaveBeenCalledTimes(1);
  });

  it("a fixture whose data changed (a new object, as the query cache gives) is classified again", () => {
    const cached = perTickCache(boardBucket);
    const now = Date.parse("2026-11-10T12:00:00Z");
    const upcoming = { id: "m1", status: "upcoming", scheduled_at: "2026-11-10T18:00:00Z", team1_id: "a", team2_id: "b", format: "bo3" };
    const first = cached(upcoming as never, now);
    expect(first).toBe(boardBucket(upcoming as never, now));
    const finished = { ...upcoming, status: "finished" };
    expect(cached(finished as never, now)).toBe(boardBucket(finished as never, now));
    expect(cached(finished as never, now)).toBe("hidden");
    expect(cached(upcoming as never, now)).toBe(first);
  });
});
