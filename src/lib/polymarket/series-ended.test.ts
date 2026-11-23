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
