import { describe, expect, it } from "vitest";
import { findRecordedCrossPageSwitches, type RecordedSwitchTrade } from "./wallet-cross-page-switches";

const market = "0x" + "a".repeat(64);
const base = Date.parse("2026-11-22T14:00:00.000Z");
const time = (seconds: number) => new Date(base + seconds * 1000).toISOString();
const trade = (id: string, side: "BUY" | "SELL", outcome: number, seconds: number,
  patch: Partial<RecordedSwitchTrade> = {}): RecordedSwitchTrade => ({
  id, wallet_id: "wallet-a", condition_id: market,
  transaction_hash: "0x" + (id.includes("sell") ? "b" : "c").repeat(64),
  side, outcome_index: outcome, outcome: outcome === 0 ? "WBT" : "Phantom",
  price: side === "SELL" ? 0.4 : 0.5,
  size: 3000,
  value_usd: side === "SELL" ? 1200 : 1500,
  timestamp: time(seconds),
  received_at: time(seconds + 2),
  created_at: time(seconds + 3),
  ...patch,
});
const asOf = base + 20 * 60_000;
const sale = trade("sell-old", "SELL", 0, 0);
const buy = trade("buy-new", "BUY", 1, 60);

describe("persisted cross-page wallet side-switch detection", () => {
  it("links a stored prior sale to a newly inserted buy of the opposite outcome", () => {
    const events = findRecordedCrossPageSwitches(
      [sale, buy], new Set(["buy-new"]), new Set(["buy-new"]), asOf);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      walletId: "wallet-a", conditionId: market,
      soldOutcomeIndex: 0, boughtOutcomeIndex: 1,
      soldUsd: 1200, boughtUsd: 1500, observedUsd: 1200,
      soldShares: 3000, boughtShares: 3000,
      soldWeightedPrice: 0.4, boughtWeightedPrice: 0.5,
      observedSoldBeforeShares: 0, observedSoldAfterShares: -3000,
      observedBoughtBeforeShares: 0, observedBoughtAfterShares: 3000,
      observedWindowStart: null,
      intervalSeconds: 60,
      tradeIds: ["buy-new", "sell-old"],
      pageEvidenceIds: ["buy-new"],
    });
  });

  it("shows only the signed exposure observed in the five-minute ledger, not official holdings", () => {
    const earlierSoldOutcomeBuy = trade("old-buy-A", "BUY", 0, -120, {
      price: 0.4, size: 4000, value_usd: 1600,
    });
    const earlierBoughtOutcomeBuy = trade("old-buy-B", "BUY", 1, -80, {
      price: 0.5, size: 500, value_usd: 250,
    });
    const events = findRecordedCrossPageSwitches(
      [earlierSoldOutcomeBuy, earlierBoughtOutcomeBuy, sale, buy],
      new Set(["buy-new"]), new Set(["buy-new"]), asOf,
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      observedSoldBeforeShares: 4000,
      observedSoldAfterShares: 1000,
      observedBoughtBeforeShares: 500,
      observedBoughtAfterShares: 3500,
      observedWindowStart: time(-120),
    });
  });

  it("does not confuse a zero observed starting balance with a proven zero inventory", () => {
    const events = findRecordedCrossPageSwitches(
      [sale, buy], new Set(["buy-new"]), new Set(["buy-new"]), asOf,
    );
    expect(events[0]?.observedWindowStart).toBeNull();
    expect(events[0]?.observedSoldAfterShares).toBe(-3000);
    // A negative observed balance is valid for incomplete historic coverage,
    // never evidence that an account was actually short 3,000 shares.
  });

  it("weights execution price by shares, not by the number of fills", () => {
    const rows = [
      trade("sell-1", "SELL", 0, 0, { size: 2000, price: 0.25, value_usd: 500 }),
      trade("sell-2", "SELL", 0, 1, { size: 1000, price: 0.7, value_usd: 700 }),
      trade("buy-1", "BUY", 1, 20, { size: 1000, price: 0.5, value_usd: 500 }),
      trade("buy-2", "BUY", 1, 21, { size: 2000, price: 0.5, value_usd: 1000 }),
    ];
    const events = findRecordedCrossPageSwitches(
      rows, new Set(["buy-1", "buy-2"]), new Set(["buy-1", "buy-2"]), asOf,
    );
    expect(events).toHaveLength(1);
    expect(events[0]?.soldUsd).toBeCloseTo(1200);
    expect(events[0]?.soldShares).toBe(3000);
    expect(events[0]?.soldWeightedPrice).toBeCloseTo(0.4);
    expect(events[0]?.boughtShares).toBe(3000);
    expect(events[0]?.boughtWeightedPrice).toBeCloseTo(0.5);
  });

  it("reconstructs the same observed switch when an earlier sale is ingested after the buy", () => {
    const result = findRecordedCrossPageSwitches(
      [sale, buy],
      // Only the earlier sale was returned by this provider page; the
      // later buy was previously persisted in a different round.
      new Set(["sell-old"]),
      new Set(["sell-old"]),
      asOf,
    );
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      soldAt: time(0),
      boughtAt: time(60),
      pageEvidenceIds: ["sell-old"],
      soldOutcome: "WBT",
      boughtOutcome: "Phantom",
    });
  });

  it("does not duplicate a switch that is fully contained in the current provider page", () => {
    expect(findRecordedCrossPageSwitches(
      [sale, buy], new Set(["sell-old","buy-new"]), new Set(["buy-new"]), asOf,
    )).toHaveLength(0);
  });

  it("reruns classification on checkpoint replay while keeping identical evidence IDs", () => {
    const first = findRecordedCrossPageSwitches(
      [sale, buy], new Set(["buy-new"]), new Set(["buy-new"]), asOf);
    const replayed = findRecordedCrossPageSwitches(
      [sale, buy], new Set(["buy-new"]), new Set(["buy-new"]), asOf);
    expect(replayed).toEqual(first);
    // The caller uses the same evidence trade IDs to create one deterministic
    // database alert, with INSERT ON CONFLICT DO NOTHING on every replay.
    expect(first[0]?.tradeIds).toEqual(replayed[0]?.tradeIds);
  });

  it("does not generate a new event without any active page evidence", () => {
    expect(findRecordedCrossPageSwitches([sale, buy], new Set(["buy-new"]),
      new Set(), asOf)).toEqual([]);
  });

  it("does not mistake selling one outcome then buying the SAME outcome for a switch", () => {
    expect(findRecordedCrossPageSwitches(
      [sale, { ...buy, outcome_index: 0, outcome: "WBT" }],
      new Set(["buy-new"]), new Set(["buy-new"]), asOf,
    )).toEqual([]);
  });
  it("does not infer opposite sides from nonbinary outcome indexes", () => {
    expect(findRecordedCrossPageSwitches([sale, { ...buy, outcome_index: 2 }],
      new Set([buy.id]), new Set([buy.id]), asOf)).toEqual([]);
  });

  it("requires five-minute temporal order and sufficient size", () => {
    for (const sample of [
      trade("buy-new", "BUY", 1, 301),
      trade("buy-new", "BUY", 1, -10),
      trade("buy-new", "BUY", 1, 60, { size: 100, value_usd: 50 }),
    ]) {
      expect(findRecordedCrossPageSwitches(
        [sale, sample], new Set(["buy-new"]), new Set(["buy-new"]), asOf,
      )).toEqual([]);
    }
  });

  it("never crosses wallet or market boundaries", () => {
    expect(findRecordedCrossPageSwitches(
      [sale, { ...buy, wallet_id: "wallet-b" }],
      new Set(["buy-new"]), new Set(["buy-new"]), asOf,
    )).toEqual([]);
    expect(findRecordedCrossPageSwitches(
      [sale, { ...buy, condition_id: "0x" + "c".repeat(64) }],
      new Set(["buy-new"]), new Set(["buy-new"]), asOf,
    )).toEqual([]);
  });


  it("handles ordinary high-cardinality collection batches with over 60 wallet/market pairs", () => {
    const additional = Array.from({ length: 95 }, (_, i) => trade(
      `noise-${i}`, "BUY", 0, 0, {
        wallet_id: `unrelated-wallet-${i}`,
        size: 10, price: 0.5, value_usd: 5,
      },
    ));
    const result = findRecordedCrossPageSwitches(
      [sale, buy, ...additional],
      new Set(["buy-new"]), new Set(["buy-new"]), asOf,
    );
    expect(result).toHaveLength(1);
    expect(result[0]?.tradeIds).toEqual(["buy-new", "sell-old"]);
  });
  it("refuses repeated trade IDs and excessive or ambiguous ledgers", () => {
    expect(() => findRecordedCrossPageSwitches(
      [sale, sale], new Set(["sell-old"]), new Set(["sell-old"]), asOf,
    )).toThrow("cross_page_ambiguous_trade_id");
    expect(() => findRecordedCrossPageSwitches(
      Array(1001).fill(sale), new Set(["sell-old"]), new Set(["sell-old"]), asOf,
    )).toThrow("cross_page_history_incomplete");
  });
});
