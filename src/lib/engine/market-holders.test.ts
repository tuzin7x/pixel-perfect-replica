import { describe, expect, it } from "vitest";
import { marketHolders } from "./market-holders";
import type { IntegrityInput, IntegrityTrade } from "./match-integrity";

let n = 0;
const t = (p: Partial<IntegrityTrade>): IntegrityTrade => ({ id: String(n++), wallet: "w1", conditionId: "s", side: "BUY", outcomeIndex: 0, size: 100, price: 0.5, ts: 1000, ...p });
const input = (trades: IntegrityTrade[]): IntegrityInput => ({
  matchId: "m", teamA: "Alpha", teamB: "Beta", kickoffMs: 0, trades,
  markets: [
    { conditionId: "s", kind: "series", label: "Série (ML)", outcomeSide: ["A", "B"] },
    { conditionId: "m2", kind: "map", mapNumber: 2, label: "Mapa 2", outcomeSide: ["B", "A"], outcomeNames: ["Beta", "Alpha"] },
    { conditionId: "ou", kind: "totals", label: "Total", outcomeSide: [null, null], outcomeNames: ["Over", "Under"] },
  ],
});

describe("market holders", () => {
  it("money, % of wallets and top holders per side of each market; sells reduce the position", () => {
    const v = marketHolders(input([
      t({ wallet: "w1", size: 200, price: 0.5 }), t({ wallet: "w2", size: 100, price: 0.6 }), t({ wallet: "w3", outcomeIndex: 1, size: 50, price: 0.4 }),
      t({ wallet: "w2", side: "SELL", size: 100, price: 0.7 }),
      t({ conditionId: "ou", wallet: "w9", outcomeIndex: 1, size: 10, price: 0.5 }),
    ]), 5000);
    expect(v.map((x) => x.label)).toEqual(["Série (ML)", "Total"]);
    const s = v[0]!;
    expect(s.sides[0]).toMatchObject({ name: "Alpha", buyUsd: 160, holders: 1 });
    expect(s.sides[0].top[0]).toMatchObject({ wallet: "w1", shares: 200 });
    expect(s.sides[1]).toMatchObject({ name: "Beta", holders: 1, buyUsd: 20 });
    expect(s.sides[0].pctHolders).toBe(0.5);
    expect(s.sides[0].pctUsd).toBeCloseTo(160 / 180);
    expect(v[1]!.sides[1]).toMatchObject({ name: "Under", holders: 1 });
    expect(s.sides[0].entries.map((e) => [e.wallet, Math.round(e.usd)])).toEqual([["w1", 100], ["w2", 60]]);
  });
});
