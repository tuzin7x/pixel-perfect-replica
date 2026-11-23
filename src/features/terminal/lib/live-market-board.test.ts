import { describe, expect, it } from "vitest";
import { projectLiveMarket, type ObservedMarketTrade } from "./live-market-board";
import type { LargeMovement } from "@/features/terminal/lib/terminal-large-movements";

const at = Date.parse("2026-11-22T20:00:00.000Z");
const condition = `0x${"a".repeat(64)}`;
const other = `0x${"b".repeat(64)}`;
const walletA = "0x" + "1".repeat(40);
const walletB = "0x" + "2".repeat(40);

function trade(
  id: string, secondsAgo: number, outcome: string,
  value_usd: unknown, extras: Partial<ObservedMarketTrade> = {},
): ObservedMarketTrade {
  return {
    id,
    condition_id: condition,
    timestamp: new Date(at - secondsAgo * 1000).toISOString(),
    side: "BUY",
    outcome,
    value_usd,
    wallet_id: "wallet-a",
    wallet: { address: walletA, alias: "Alfa" },
    ...extras,
  };
}

function movement(kind: LargeMovement["kind"], conditionId = condition): LargeMovement {
  return {
    id: kind, kind, conditionId, walletIds: ["wallet-a"],
    at: new Date(at - 30_000).toISOString(),
    valueUsd: 1200,
    tradeIds: ["buy-a"],
    coverage: "trades",
  };
}

describe("money-board evidence projections", () => {
  it("keeps each verified market independent and shows 1/5/15-minute BUY windows", () => {
    const rows = [
      trade("buy-a", 15, "Equipe A", 1200),
      trade("buy-b", 120, "Equipe B", 300),
      trade("sell", 20, "Equipe B", 9999, { side: "SELL" }),
      trade("old", 600, "Equipe B", 500),
      trade("other", 10, "Equipe X", 9000, { condition_id: other }),
      trade("future", -90, "Equipe B", 9000),
    ];
    const result = projectLiveMarket(rows, condition, at, []);
    expect(result.windows.map((window) => [window.minutes, window.tradeCount, window.buyUsd]))
      .toEqual([[1, 2, 1200], [5, 3, 1500], [15, 4, 2000]]);
    expect(result.windows[1]!.leaders.map((side) => [side.name, side.percent]))
      .toEqual([["Equipe A", 80], ["Equipe B", 20]]);
    expect(result.lastTradeAt).toBe(rows[0]!.timestamp);
    expect(result.recent).toHaveLength(4);
  });

  it("never infers a percentage from unknown USD amounts or unnamed outcomes", () => {
    const missingValue = trade("missing", 5, "Equipe A", null);
    const unknownOutcome = trade("unnamed", 6, "", 30);
    const result = projectLiveMarket([missingValue, unknownOutcome], condition, at, []);
    for (const window of result.windows) {
      expect(window.complete).toBe(false);
      expect(window.buyUsd).toBeNull();
      expect(window.leaders).toEqual([]);
    }
  });

  it("qualifies wallet highlights only through existing same-condition movements", () => {
    const rows = [
      trade("buy-a", 15, "Equipe A", 1500),
      trade("buy-b", 35, "Equipe B", 300, {
        wallet_id: "wallet-b", wallet: { address: walletB, alias: "Beta" },
      }),
      trade("other", 10, "Equipe B", 5000, { condition_id: other }),
    ];
    const withOtherMarketOnly = projectLiveMarket(rows, condition, at, [movement("large-buy", other)]);
    expect(withOtherMarketOnly.notableWallets).toEqual([]);
    const withVerifiedMove = projectLiveMarket(rows, condition, at, [
      movement("large-buy"), movement("side-switch"), movement("large-buy", other),
    ]);
    expect(withVerifiedMove.notableWallets).toEqual([{
      id: "wallet-a", address: walletA, alias: "Alfa", tradeCount: 1, observedUsd: 1500,
    }]);
    expect(withVerifiedMove.sideSwitches).toBe(1);
    expect(withVerifiedMove.largeMoves).toBe(2);
    expect(withVerifiedMove.concentration).toBeCloseTo(1500 / 1800 * 100);
  });

  it("does not claim full coverage or fresh action when there are no observations", () => {
    const result = projectLiveMarket([], condition, at, []);
    expect(result.lastTradeAt).toBeNull();
    expect(result.notableWallets).toEqual([]);
    expect(result.windows.every((window) =>
      window.tradeCount === 0 && window.buyCount === 0 && window.leaders.length === 0,
    )).toBe(true);
    expect(result.concentration).toBeNull();
  });

  it("rejects concentration estimates when even one BUY wallet has no identity", () => {
    const result = projectLiveMarket([
      trade("known", 20, "Equipe A", 1200),
      trade("anonymous", 30, "Equipe B", 150, { wallet_id: null, wallet: null }),
    ], condition, at, [movement("large-buy")]);
    expect(result.concentration).toBeNull();
    expect(result.notableWallets).toHaveLength(1);
  });
});
