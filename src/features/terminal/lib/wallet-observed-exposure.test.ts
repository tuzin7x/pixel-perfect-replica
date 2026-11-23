import { describe, expect, it } from "vitest";
import { observedWindowExposure, type WindowFill } from "./wallet-observed-exposure";

const conditionId = "0x" + "a".repeat(64);
const walletId = "wallet-123";
const t = Date.parse("2026-11-22T14:00:00Z");
const fill = (id: string, side: "BUY" | "SELL", outcome_index: number, size: number, offset: number): WindowFill => ({
  id, wallet_id: walletId, condition_id: conditionId, side, outcome_index, size,
  timestamp: new Date(t + offset * 1000).toISOString(),
});
const recorded = new Set(["sell", "buy"]);

describe("bounded observed market exposure", () => {
  it("shows before and after only for fills in the recorded window", () => {
    expect(observedWindowExposure([
      fill("earlier-sale-side-buy", "BUY", 0, 4000, -120),
      fill("earlier-buy-side-buy", "BUY", 1, 500, -90),
      fill("sell", "SELL", 0, 3000, 0),
      fill("buy", "BUY", 1, 3000, 60),
    ], walletId, conditionId, 0, 1, t, 3000, 3000, recorded)).toEqual({
      observedSoldBeforeShares: 4000, observedSoldAfterShares: 1000,
      observedBoughtBeforeShares: 500, observedBoughtAfterShares: 3500,
      observedWindowStart: new Date(t - 120000).toISOString(),
    });
  });
  it("does not confuse missing opening inventory with a verified short position", () => {
    const result = observedWindowExposure([
      fill("sell", "SELL", 0, 3000, 0), fill("buy", "BUY", 1, 3000, 60),
    ], walletId, conditionId, 0, 1, t, 3000, 3000, recorded);
    expect(result.observedSoldAfterShares).toBe(-3000);
    expect(result.observedWindowStart).toBeNull();
  });
  it("refuses to invent a prior balance when an unverified same-second fill exists", () => {
    const result = observedWindowExposure([
      fill("other", "BUY", 0, 100, 0),
      fill("sell", "SELL", 0, 3000, 0),
    ], walletId, conditionId, 0, 1, t, 3000, 3000, recorded);
    expect(result.observedSoldBeforeShares).toBeNull();
    expect(result.observedBoughtAfterShares).toBeNull();
  });
  it("rejects missing quantity, ambiguous outcomes and invalid prior timestamps", () => {
    for (const bad of [
      { ...fill("prior", "BUY", 0, 100, -15), size: null },
      { ...fill("prior", "BUY", 0, 100, -15), outcome_index: null },
      { ...fill("prior", "BUY", 0, 100, -15), timestamp: "invalid" },
    ]) {
      const result = observedWindowExposure([bad], walletId, conditionId, 0, 1, t, 3000, 3000, recorded);
      expect(result.observedSoldBeforeShares).toBeNull();
      expect(result.observedWindowStart).toBeNull();
    }
  });
  it("does not mix different wallets or market conditions", () => {
    const result = observedWindowExposure([
      { ...fill("wrong-wallet", "BUY", 0, 9999, -15), wallet_id: "someone-else" },
      { ...fill("wrong-market", "BUY", 0, 9999, -15), condition_id: "0x" + "b".repeat(64) },
    ], walletId, conditionId, 0, 1, t, 3000, 3000, recorded);
    expect(result.observedSoldBeforeShares).toBe(0);
  });
});
