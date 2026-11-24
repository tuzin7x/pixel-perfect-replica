import { describe, expect, it } from "vitest";
import { seriesEndedFromGamma } from "./series-ended";

describe("series ended on Polymarket", () => {
  it("reads ended + the 98%+ side (real shape of Revise x KAMUI, 2026-11-23)", () => {
    expect(seriesEndedFromGamma({ outcomes: '["Revise","KAMUI"]', outcomePrices: '["0.9995","0.0005"]', closed: false, events: [{ ended: true, live: false, score: "000-000|1-1|Bo3" }] }))
      .toEqual({ ended: true, leader: "Revise", leaderPrice: 0.9995 });
  });
  it("is null while the event is not ended, and names no side below 98%", () => {
    expect(seriesEndedFromGamma({ outcomes: '["A","B"]', outcomePrices: '["0.6","0.4"]', events: [{ ended: false }] })).toBeNull();
    expect(seriesEndedFromGamma({ outcomes: '["A","B"]', outcomePrices: '["0.6","0.4"]', events: [{ ended: true }] })).toEqual({ ended: true, leader: null, leaderPrice: null });
  });
});

import { isStaleLive } from "./series-ended";
describe("stuck live fixtures", () => {
  it("live 12 h+ after kickoff is stuck; finished or recent live is not", () => {
    const now = Date.parse("2026-11-24T12:00:00Z");
    expect(isStaleLive("live", Date.parse("2026-11-21T09:09:25Z"), now)).toBe(true);
    expect(isStaleLive("live", now - 3 * 3_600_000, now)).toBe(false);
    expect(isStaleLive("finished", Date.parse("2026-11-21T09:09:25Z"), now)).toBe(false);
  });
});

import { seriesOverByScore } from "./series-ended";
describe("series over by score", () => {
  it("ended flag or the maps a side needs", () => {
    expect(seriesOverByScore("000-000|0-2|Bo3", false)).toBe(true);
    expect(seriesOverByScore("013-009|1-1|Bo3", false)).toBe(false);
    expect(seriesOverByScore("000-000|1-0|Bo1", null)).toBe(true);
    expect(seriesOverByScore("000-000|2-2|Bo5", false)).toBe(false);
    expect(seriesOverByScore(null, true)).toBe(true);
  });
});
