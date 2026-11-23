import { describe, expect, it } from "vitest";
import { summarizePublicFill, publicFillMatchesMarket } from "./terminal-live-source.server";
import { parseTerminalGammaMarket } from "./terminal-market-identity.server";

const trade = {
  id: "public-fill-test",
  proxy_wallet: "0x" + "a".repeat(40),
  condition_id: "0x" + "b".repeat(64),
  transaction_hash: "0x" + "c".repeat(64),
  token_id: "123456789",
  outcome: "Phantom",
  outcome_index: 1,
  side: "BUY" as const,
  size: "2000",
  price: "0.55",
  timestamp: "2026-11-22T12:00:00.000Z",
};

describe("public live source fill filtering", () => {
  it("uses measured notional and preserves wallet, outcome and source timestamp", () => {
    const observed = summarizePublicFill(trade);
    expect(observed).toMatchObject({
      wallet: trade.proxy_wallet,
      conditionId: trade.condition_id,
      outcome: "Phantom", outcomeIndex: 1,
      side: "BUY", size: 2000, price: 0.55,
      valueUsd: 1100, at: trade.timestamp,
      transactionHash: trade.transaction_hash,
    });
  });
  it("excludes fills below $1,000 and malformed evidence without inventing a trade", () => {
    expect(summarizePublicFill({ ...trade, size: "100", price: "0.55" })).toBeNull();
    expect(summarizePublicFill({ ...trade, size: "2000", price: "1.2" })).toBeNull();
    expect(summarizePublicFill({ ...trade, transaction_hash: "not-a-tx" })).toBeNull();
    expect(summarizePublicFill({ ...trade, proxy_wallet: "nobody" })).toBeNull();
    expect(summarizePublicFill({ ...trade, timestamp: "invalid" })).toBeNull();
  });
  it("requires the same condition, token and binary outcome before attaching market evidence", () => {
    const fill = summarizePublicFill(trade);
    const market = parseTerminalGammaMarket({ conditionId: trade.condition_id, outcomes: ["Other", "Phantom"], clobTokenIds: ["111", trade.token_id] }, new Set([trade.condition_id]), trade.timestamp);
    if (!fill || !market) throw new Error("fixture invalid");
    expect(publicFillMatchesMarket(fill, market)).toBe(true);
    expect(publicFillMatchesMarket({ ...fill, tokenId: "111" }, market)).toBe(false);
    expect(publicFillMatchesMarket({ ...fill, conditionId: `0x${"d".repeat(64)}` }, market)).toBe(false);
    expect(publicFillMatchesMarket({ ...fill, outcomeIndex: 0 }, market)).toBe(false);
  });
});
