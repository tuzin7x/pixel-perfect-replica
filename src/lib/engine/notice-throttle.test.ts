import { describe, expect, it } from "vitest";
import { planNotices, DEFAULT_NOTICE_PREFS } from "./notice-throttle";

const m = (key: string, matchKey: string, usd: number, kind = "entrou") => ({ key, matchKey, kind, usd, at: 1000 });

describe("notice throttle", () => {
  it("one notice per match, biggest money first, at most 2", () => {
    const r = planNotices([m("a", "x", 200), m("b", "x", 300), m("c", "y", 5000), m("d", "z", 50)], new Map(), 10_000, DEFAULT_NOTICE_PREFS);
    expect(r.show.map((g) => [g.matchKey, g.items.length, g.usd])).toEqual([["y", 1, 5000], ["x", 2, 500]]);
    expect(r.held).toBe(1);
  });
  it("a match that just popped waits 10 min", () => {
    const r = planNotices([m("a", "x", 9000)], new Map([["x", 9 * 60_000]]), 10 * 60_000, DEFAULT_NOTICE_PREFS);
    expect(r.show).toEqual([]);
  });
  it("important only keeps elite and US$ 1,000+; off and mute show nothing", () => {
    const fresh = [m("a", "x", 200), m("b", "y", 1500), m("c", "z", 300, "elite")];
    expect(planNotices(fresh, new Map(), 0, { mode: "importantes", muteUntil: 0 }).show.map((g) => g.matchKey).sort()).toEqual(["y", "z"]);
    expect(planNotices(fresh, new Map(), 0, { mode: "desligado", muteUntil: 0 }).show).toEqual([]);
    expect(planNotices(fresh, new Map(), 5, { mode: "todos", muteUntil: 10 }).show).toEqual([]);
  });
});
