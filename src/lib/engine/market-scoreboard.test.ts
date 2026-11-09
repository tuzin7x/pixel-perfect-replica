import { describe, expect, it } from "vitest";
import { marketFairForPick, marketScoreboard } from "./market-scoreboard";

describe("marketScoreboard", () => {
  it("compares the bot's hits and log loss with the market's on the same picks", () => {
    const rows = [
      ...Array.from({ length: 4 }, () => ({ botP: 0.6, marketP: 0.8, won: true })),
      { botP: 0.6, marketP: 0.8, won: false },
    ];
    const s = marketScoreboard(rows);
    expect(s).toMatchObject({ n: 5, hits: 4, hitRate: 0.8 });
    expect(s.marketExpectedHits).toBeCloseTo(4);
    expect(s.marketExpectedRate).toBeCloseTo(0.8);
    expect(s.botLogLoss!).toBeCloseTo(0.592, 2);
    expect(s.marketLogLoss!).toBeCloseTo(0.500, 2);
    expect(s.botBeatsMarket).toBe(false);
    expect(s.hitRateCi).not.toBeNull();
  });
  it("is empty without valid rows", () => {
    expect(marketScoreboard([{ botP: 1, marketP: 0.5, won: true }])).toMatchObject({ n: 0, hitRate: null, botLogLoss: null, botBeatsMarket: false });
  });
});

describe("marketFairForPick", () => {
  const snap = { team1_id: "a", team2_id: "b", team1_ask: 0.62, team1_bid: 0.58, team2_ask: 0.42, team2_bid: 0.38 };
  it("normalises the two midpoints and orients them to the picked team", () => {
    expect(marketFairForPick(snap, "a")).toBeCloseTo(0.6);
    expect(marketFairForPick(snap, "b")).toBeCloseTo(0.4);
    expect(marketFairForPick(snap, "z")).toBeNull();
  });
  it("rejects empty or wide books", () => {
    expect(marketFairForPick({ ...snap, team1_ask: 0.95, team1_bid: 0.05 }, "a")).toBeNull();
    expect(marketFairForPick({ ...snap, team2_bid: null }, "a")).toBeNull();
  });
});
