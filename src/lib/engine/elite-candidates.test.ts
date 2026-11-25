import { describe, expect, it } from "vitest";
import { centroid, profileOf, rankCandidates, similarity, type PublicTrade } from "./elite-candidates";

const day = 86_400;
const tr = (n: number, o: Partial<PublicTrade> = {}): PublicTrade[] => Array.from({ length: n }, (_, i) => ({
  title: "Counter-Strike: A vs B - Map 2 Winner", side: "BUY", size: 400, price: 0.4, timestamp: 1_790_000_000 + Math.floor(i / 3) * day, ...o,
}));

describe("elite candidates (owner 2026-11-25)", () => {
  it("profiles a wallet by where and how it bets", () => {
    const p = profileOf([...tr(30), ...tr(10, { title: "Will X win the election?", size: 100, price: 0.5 })], 5000)!;
    expect(p.csShare).toBeGreaterThan(0.85);
    expect(p.mapShare).toBe(1);
    expect(p.avgBuyPrice).toBeCloseTo(0.425, 2);
    expect(profileOf(tr(3), 0)).toBeNull();
  });
  it("a wallet that bets like the elite scores high; a sports bettor scores low", () => {
    const elite = centroid([profileOf(tr(40), 1)!, profileOf(tr(40, { size: 600 }), 1)!])!;
    const twin = profileOf(tr(40, { size: 500 }), 9000)!;
    const other = profileOf(tr(40, { title: "NBA: Lakers vs Celtics", size: 20, price: 0.9 }), 9000)!;
    expect(similarity(twin, elite).score).toBeGreaterThanOrEqual(90);
    expect(similarity(other, elite).score).toBeLessThan(40);
  });
  it("never suggests an elite wallet, a losing wallet or one with few trades", () => {
    const elite = centroid([profileOf(tr(40), 1)!])!;
    const good = profileOf(tr(40), 5000)!;
    const out = rankCandidates([
      { address: "0xA", profile: good, csUsd14d: 5000, matches14d: 4 },
      { address: "0xE", profile: good, csUsd14d: 9000, matches14d: 4 },
      { address: "0xL", profile: { ...good, pnl: -10 }, csUsd14d: 9000, matches14d: 4 },
      { address: "0xF", profile: { ...good, trades: 10 }, csUsd14d: 9000, matches14d: 4 },
    ], elite, new Set(["0xe"]));
    expect(out.map((c) => c.address)).toEqual(["0xa"]);
    expect(out[0]!.reasons.join(" ")).toMatch(/do dinheiro em CS/);
  });
});
