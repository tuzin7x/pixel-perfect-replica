import { describe, expect, it } from "vitest";
import { radarOrder, radarStats } from "./radar-stats";
import type { IntegrityInput, IntegrityTrade } from "./match-integrity";

let n = 0;
const t = (p: Partial<IntegrityTrade>): IntegrityTrade => ({ id: String(n++), wallet: "w1", conditionId: "s", side: "BUY", outcomeIndex: 0, size: 100, price: 0.5, ts: 1000, ...p });
const input = (trades: IntegrityTrade[]): IntegrityInput => ({ matchId: "m", teamA: "Alpha", teamB: "Beta", kickoffMs: 99_999, trades,
  markets: [{ conditionId: "s", kind: "series", label: "Série (ML)", outcomeSide: ["A", "B"] }] });

describe("radar stats", () => {
  it("largest single bet (one order split in fills = one bet), big bets of US$ 2,000+, herd on the series", () => {
    const r = radarStats(input([
      t({ wallet: "whale", size: 3000, price: 0.5, txHash: "0xa" }), t({ wallet: "whale", size: 1000, price: 0.5, txHash: "0xa" }),
      t({ wallet: "w2", size: 100, txHash: "0xb" }), t({ wallet: "w3", size: 100, txHash: "0xc" }), t({ wallet: "w4", outcomeIndex: 1, size: 100, txHash: "0xd" }),
      t({ wallet: "late", size: 9000, price: 0.99, txHash: "0xe" }),
    ]), 5000);
    expect(r.maxBet).toMatchObject({ usd: 2000, wallet: "whale", outcome: "Alpha" });
    expect(r.bigBets).toBe(1);
    expect(r.herd).toMatchObject({ side: "A", wallets: 3 });
  });
  it("orders big bets first, then the largest bet, then the herd", () => {
    const a = { maxBet: { usd: 500, wallet: "", outcome: "", market: "" }, bigBets: 0, herd: { side: "A" as const, wallets: 90, pct: 0.9 }, holders: 100 };
    const b = { ...a, bigBets: 1, maxBet: { ...a.maxBet, usd: 2500 }, herd: { side: "A" as const, wallets: 5, pct: 0.5 } };
    expect([a, b].sort(radarOrder)[0]).toBe(b);
  });
});
