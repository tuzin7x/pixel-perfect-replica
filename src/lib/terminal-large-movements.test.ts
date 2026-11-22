import { describe, expect, it } from "vitest";
import {
  DEFAULT_LARGE_TRADE_USD,
  normalizeLargeTradeThreshold,
  largeWalletMarketKey,
  analyzeLargeMovements,
  type LargeWalletTrade,
  type LargeMovementContext,
} from "./terminal-large-movements";

const base = Date.parse("2026-11-22T12:00:00Z"),
  asOf = base + 30 * 60_000;
const at = (seconds: number) => new Date(base + seconds * 1000).toISOString();
const condition = (i = 1) => `0x${i.toString(16).padStart(64, "0")}`;
const fill = (
  id: string,
  usd: number,
  seconds = 0,
  patch: Partial<LargeWalletTrade> = {},
): LargeWalletTrade => ({
  id,
  wallet_id: "wallet-a",
  condition_id: condition(),
  outcome_index: 0,
  outcome: "Equipe A",
  side: "BUY",
  value_usd: usd,
  size: usd * 2,
  price: 0.5,
  timestamp: at(seconds),
  received_at: at(seconds + 0.01),
  created_at: at(seconds + 0.02),
  ...patch,
});
const analyze = (rows: LargeWalletTrade[], context: LargeMovementContext[] = []) =>
  analyzeLargeMovements(rows, 1000, asOf, context);
const ofKind = (rows: LargeWalletTrade[], kind: string, context: LargeMovementContext[] = []) =>
  analyze(rows, context).movements.filter((row) => row.kind === kind);
const price = (
  seconds: number,
  midpoint: number,
  patch: Partial<LargeMovementContext> = {},
): LargeMovementContext =>
  ({
    conditionId: condition(),
    outcomeIndex: 0,
    at: at(seconds),
    knownAt: at(seconds + 1),
    source: "polymarket",
    kind: "price",
    midpoint,
    ...patch,
  }) as LargeMovementContext;
const sport = (seconds: number, patch: Partial<LargeMovementContext> = {}): LargeMovementContext =>
  ({
    conditionId: condition(),
    outcomeIndex: 0,
    at: at(seconds),
    knownAt: at(seconds + 1),
    source: "verified-sports",
    kind: "sports",
    state: "trailing",
    changed: true,
    ...patch,
  }) as LargeMovementContext;

describe("large movement threshold and qualification", () => {
  it("defaults to $1000 and normalizes arbitrary values to safe cents", () => {
    expect(DEFAULT_LARGE_TRADE_USD).toBe(1000);
    for (const value of [null, undefined, true, {}, "", " ", NaN, Infinity, -1, 0, 0.001])
      expect(normalizeLargeTradeThreshold(value)).toBe(1000);
    expect(normalizeLargeTradeThreshold("1234.567")).toBe(1234.57);
    expect(normalizeLargeTradeThreshold(1.005)).toBe(1.01);
    expect(normalizeLargeTradeThreshold(1000.005)).toBe(1000.01);
    expect(largeWalletMarketKey("wallet-a", `0x${"A".repeat(64)}`)).toBe(
      largeWalletMarketKey("wallet-a", `0x${"a".repeat(64)}`),
    );
  });
  it("accepts a verified $1.00 share price without accepting out-of-range prices", () => {
    const atOne = fill("at-one", 1000, 0, { size: 1000, price: 1 });
    expect(ofKind([atOne], "large-buy")).toHaveLength(1);
    expect(analyze([atOne]).wallets.get("wallet-a")?.largestTradeUsd).toBe(1000);
    for (const invalidPrice of [0, -0.01, 1.001, Infinity, NaN]) {
      const bad = fill("invalid", 1000, 0, { size: 1000, price: invalidPrice });
      expect(ofKind([bad], "large-buy")).toHaveLength(0);
    }
    expect(ofKind([fill("conflict", 1000, 0, { size: 1001, price: 1 })], "large-buy")).toHaveLength(0);
  });
  it("never adds small fills or exposure across different conditions", () => {
    const result = analyze(
      Array.from({ length: 10 }, (_, i) =>
        fill(`fill-${i}`, 200, i, { condition_id: condition(i + 1) }),
      ),
    );
    expect(result.wallets.size).toBe(0);
    expect(result.qualifyingPairs.size).toBe(0);
    expect(result.movements).toEqual([]);
    expect(analyze([fill("below", 999.99)]).wallets.size).toBe(0);
    expect(ofKind([fill("equal", 1000)], "large-buy")).toHaveLength(1);
  });
  it("accumulates small buys across provable outcomes only inside the same condition", () => {
    const rows = [0, 1, 0, 1].map((outcome, i) =>
      fill(`buy-${i}`, 250, i, { outcome_index: outcome }),
    );
    const result = analyze(rows);
    expect(result.wallets.get("wallet-a")).toMatchObject({
      largestTradeUsd: 250,
      peakEntryUsd: 1000,
    });
    expect(result.qualifyingPairs).toEqual(
      new Set([largeWalletMarketKey("wallet-a", condition())]),
    );
    expect(result.movements.find((row) => row.kind === "accumulated-entry")).toMatchObject({
      valueUsd: 1000,
      tradeIds: rows.map((row) => row.id),
    });
    expect(result.movements.find((row) => row.kind === "accumulated-entry")?.detail).toContain(
      "Não representa o saldo completo",
    );
    expect(analyze(rows.map((row) => ({ ...row, outcome_index: null }))).wallets.size).toBe(0);
  });
  it("subtracts FIFO purchase cost using quantities, not gross sale proceeds, before a refill", () => {
    const closed = [
      fill("buy", 600),
      fill("sell", 840, 10, { side: "SELL", size: 1200, price: 0.7 }),
      fill("refill", 600, 20),
    ];
    expect(analyze(closed).wallets.size).toBe(0);
    const partial = [
      fill("buy", 600),
      fill("sell", 200, 10, { side: "SELL" }),
      fill("refill", 600, 20),
    ];
    expect(analyze(partial).wallets.get("wallet-a")?.peakEntryUsd).toBeCloseTo(1000);
    expect(ofKind(partial, "accumulated-entry")[0]?.tradeIds).toEqual(["buy", "refill", "sell"]);
    const differentCosts = [
      fill("first", 600),
      fill("second", 300, 1, { price: 0.3, size: 1000 }),
      fill("sell", 500, 2, { side: "SELL" }),
      fill("refill", 550, 3),
    ];
    expect(analyze(differentCosts).wallets.size).toBe(0);
  });
  it("retains individual facts but refuses accumulation without quantity or a provable outcome", () => {
    const unknown = (id: string, usd: number, seconds: number) => {
      const row = fill(id, usd, seconds);
      delete row.size;
      delete row.price;
      return row;
    };
    expect(analyze([unknown("a", 600, 0), unknown("b", 600, 1)]).wallets.size).toBe(0);
    expect(ofKind([unknown("a", 1200, 0)], "large-buy")).toHaveLength(1);
    expect(analyze([fill("a", 600), unknown("sale", 500, 1), fill("b", 600, 2)]).wallets.size).toBe(
      1,
    );
    const sale = { ...unknown("sale", 500, 1), side: "SELL" };
    expect(analyze([fill("a", 600), sale, fill("b", 600, 2)]).wallets.size).toBe(0);
  });
  it("deduplicates identical IDs and quarantines conflicting or inconsistent records", () => {
    const single = fill("same", 600);
    expect(analyze([single, { ...single }]).wallets.size).toBe(0);
    const conflict = fill("same", 1400);
    expect(analyze([single, conflict]).wallets.size).toBe(0);
    expect(analyze([conflict, single]).wallets.size).toBe(0);
    expect(analyze([fill("bad", 1500, 0, { size: 10 })]).wallets.size).toBe(0);
    const rows = [
      fill("a", 600),
      fill("bad-sale", 500, 1, { side: "SELL", size: -1 }),
      fill("b", 600, 2),
    ];
    expect(analyze(rows).wallets.size).toBe(0);
  });
  it("does not invent same-timestamp buy/sell order or FIFO order for different-price tied buys", () => {
    expect(
      analyze([fill("a", 600), fill("s", 600, 0, { side: "SELL" }), fill("b", 600, 1)]).wallets
        .size,
    ).toBe(0);
    const tied = [
      fill("a", 700),
      fill("b", 200, 0, { price: 0.4, size: 500 }),
      fill("s", 250, 1, { side: "SELL" }),
      fill("c", 600, 2),
    ];
    expect(analyze(tied).wallets.size).toBe(0);
    expect(analyze([...tied].reverse())).toEqual(analyze(tied));
  });
  it("ignores future knowledge and points lastAt to relevant movements, not another market's small fill", () => {
    const result = analyze([
      fill("large", 1200, 0),
      fill("small", 10, 100, { condition_id: condition(2) }),
      fill("future", 5000, 2000),
    ]);
    expect(result.wallets.get("wallet-a")?.lastAt).toBe(at(0));
    expect(result.wallets.get("wallet-a")?.largestTradeUsd).toBe(1200);
    expect(analyze([fill("future-receipt", 1200, 0, { received_at: at(2000) })]).wallets.size).toBe(
      0,
    );
  });
});

describe("observed sequence and proximity", () => {
  it("emits one switch per episode, requiring relevant sold and bought volume in causal order", () => {
    const rows = [
      fill("sell", 1100, 0, { side: "SELL" }),
      fill("buy-a", 500, 10, { outcome_index: 1 }),
      fill("buy-b", 600, 20, { outcome_index: 1 }),
      fill("buy-c", 500, 30, { outcome_index: 1 }),
    ];
    const switches = ofKind(rows, "side-switch");
    expect(switches).toHaveLength(1);
    expect(switches[0]).toMatchObject({
      valueUsd: 1100,
      tradeIds: ["buy-a", "buy-b", "sell"],
      at: at(20),
    });
    expect(switches[0]?.detail).toContain("Não comprova liquidação");
    expect(
      ofKind(
        [fill("tiny-sale", 10, 0, { side: "SELL" }), fill("buy", 2000, 1, { outcome_index: 1 })],
        "side-switch",
      ),
    ).toEqual([]);
    expect(
      ofKind([rows[0]!, fill("late", 1100, 301, { outcome_index: 1 })], "side-switch"),
    ).toEqual([]);
    expect(
      ofKind(
        [rows[0]!, fill("other", 1100, 10, { outcome_index: 1, condition_id: condition(2) })],
        "side-switch",
      ),
    ).toEqual([]);
    expect(
      ofKind([rows[0]!, fill("same-time", 1100, 0, { outcome_index: 1 })], "side-switch"),
    ).toEqual([]);
  });
  it("does not report a binary side switch for invalid or nonbinary outcomes", () => {
    const sale = fill("sale", 1200, 0, { side: "SELL", outcome_index: 0 });
    const opposite = fill("opposite", 1200, 10, { outcome_index: 1 });
    expect(ofKind([sale, opposite], "side-switch")).toHaveLength(1);
    for (const invalid of [2, 3, 255, -1, 0.5]) {
      expect(ofKind([sale, fill("invalid-buy", 1200, 10, { outcome_index: invalid })], "side-switch"))
        .toEqual([]);
      expect(ofKind([fill("invalid-sale", 1200, 0, { side: "SELL", outcome_index: invalid }), opposite], "side-switch"))
        .toEqual([]);
    }
    expect(ofKind([sale, fill("same-outcome", 1200, 10, { outcome_index: 0 })], "side-switch"))
      .toEqual([]);
    expect(ofKind([sale, fill("other-wallet", 1200, 10, { outcome_index: 1, wallet_id: "wallet-b" })], "side-switch"))
      .toEqual([]);
  });
  it("requires real burst volume and each correlated wallet to contribute the threshold itself", () => {
    const burst = Array.from({ length: 3 }, (_, i) => fill(`burst-${i}`, 400, i));
    expect(ofKind(burst, "burst")).toHaveLength(1);
    expect(
      ofKind(
        burst.map((row, i) => ({ ...row, condition_id: condition(i + 1) })),
        "burst",
      ),
    ).toHaveLength(0);
    const same = [fill("a", 1200), fill("b", 1000, 60, { wallet_id: "wallet-b" })];
    expect(ofKind(same, "correlated")[0]).toMatchObject({
      valueUsd: 2200,
      walletIds: ["wallet-a", "wallet-b"],
    });
    expect(
      ofKind([same[0]!, fill("dust", 10, 1, { wallet_id: "wallet-b" })], "correlated"),
    ).toEqual([]);
    expect(
      ofKind([fill("a", 600), fill("b", 600, 1, { wallet_id: "wallet-b" })], "correlated"),
    ).toEqual([]);
    for (const patch of [
      { outcome_index: 1 },
      { side: "SELL" },
      { condition_id: condition(2) },
      { timestamp: at(61), received_at: at(61.01), created_at: at(61.02) },
    ])
      expect(ofKind([same[0]!, { ...same[1]!, ...patch }], "correlated")).toEqual([]);
  });
});

describe("causal explicit context", () => {
  it("emits a price move only for a relevant BUY bracketed by observed prices of the same source", () => {
    const rows = [fill("buy", 1200, 10)],
      context = [price(0, 0.5), price(20, 0.56)];
    expect(ofKind(rows, "price-move", context)[0]).toMatchObject({
      at: at(21),
      coverage: "price",
      valueUsd: 1200,
      tradeIds: ["buy"],
    });
    expect(ofKind([{ ...rows[0]!, side: "SELL" }], "price-move", context)).toEqual([]);
    for (const contexts of [
      [price(0, 0.5), price(20, 0.51)],
      [price(0, 0.5), price(20, 0.56, { source: "other" })],
      [price(0, 0.5, { knownAt: at(11) }), price(20, 0.56)],
      [price(0, 0.5), price(20, 0.56, { knownAt: at(2000) })],
    ])
      expect(ofKind(rows, "price-move", contexts)).toEqual([]);
    expect(ofKind(rows, "price-move", [price(0, 0.5), price(20, 0.56), price(20, 0.7)])).toEqual(
      [],
    );
  });
  it("requires source-backed sport state before relevant fills and never invents a score", () => {
    const buy = [fill("buy", 1200, 10)];
    expect(ofKind(buy, "trailing-buy", [sport(5, { changed: false })])[0]?.coverage).toBe("sport");
    const sale = [{ ...buy[0]!, side: "SELL" }];
    expect(ofKind(sale, "context-sell", [sport(5)])).toHaveLength(1);
    expect(ofKind(sale, "context-sell", [sport(5, { changed: false })])).toEqual([]);
    for (const item of [
      sport(5, { knownAt: at(11) }),
      sport(5, { knownAt: at(2000) }),
      sport(5, { source: " " }),
      sport(5, { outcomeIndex: 1 }),
      sport(5, { state: "leading" }),
    ])
      expect(ofKind(buy, "trailing-buy", [item])).toEqual([]);
    const split = [fill("before", 900), fill("after", 200, 10)];
    expect(ofKind(split, "trailing-buy", [sport(5)])).toEqual([]);
    const undated = fill("legacy", 1200, 10);
    delete undated.received_at;
    delete undated.created_at;
    expect(ofKind([undated], "large-buy")).toHaveLength(1);
    expect(ofKind([undated], "trailing-buy", [sport(5)])).toEqual([]);
  });
});

describe("bounded pure analysis", () => {
  it("fails closed on oversized slices and never mutates source rows", () => {
    expect(() => analyzeLargeMovements([fill("a", 1200)], 1000, NaN)).toThrow(RangeError);
    expect(() => analyze(Array.from({ length: 10001 }, (_, i) => fill(String(i), 1, i)))).toThrow(
      RangeError,
    );
    const rows = Object.freeze([Object.freeze(fill("b", 600, 1)), Object.freeze(fill("a", 600))]);
    expect(analyzeLargeMovements(rows, 1000, asOf).wallets.get("wallet-a")?.peakEntryUsd).toBe(
      1200,
    );
    expect(rows[0]?.id).toBe("b");
  });
  it("processes ten thousand fills of one wallet/condition with bounded evidence", () => {
    const rows = Array.from({ length: 10000 }, (_, i) => fill(`fill-${i}`, 10, i / 100));
    const result = analyze(rows);
    expect(result.wallets.get("wallet-a")).toMatchObject({
      largestTradeUsd: 10,
      peakEntryUsd: 100000,
    });
    expect(ofKind(rows, "accumulated-entry")).toHaveLength(1);
    expect(result.movements.filter((row) => row.kind === "burst")).toHaveLength(1);
  });
});
