import { describe, expect, it } from "vitest";
import {
  reconcileWalletTrades,
  type WalletEvidence,
  type WalletReconciliationInput,
  type WalletReconciliationTrade,
  type WalletVerifiedFee,
} from "./wallet-reconciliation";

const walletId = "stored-wallet";
const conditionId = `0x${"a".repeat(64)}`;
const token = { conditionId, tokenId: "1", outcomeIndex: 0, outcome: "A" };
const from = "2026-11-01T00:00:00.000Z";
const asOf = "2026-11-21T00:00:00.000Z";
const evidence: WalletEvidence = { verified: true, sourceId: "stored-test-attestation", sourceUrl: "stored://test/attestation", observedAt: asOf };
const knownFee = (amountUsd: number | string = 0): WalletVerifiedFee => ({ amountUsd, evidence });
function trade(n: number, side: "BUY" | "SELL", size: number | string, price: number | string,
  overrides: Partial<WalletReconciliationTrade> = {}): WalletReconciliationTrade {
  return { wallet_id: walletId, condition_id: conditionId, token_id: token.tokenId, outcome_index: 0, outcome: "A", side,
    size, price, timestamp: `2026-11-${String(2 + n).padStart(2, "0")}T00:00:00.000Z`, transaction_hash: `0x${String(n + 1).padStart(64, "0")}`,
    feeUsd: knownFee(), ...overrides };
}
function input(trades: WalletReconciliationTrade[], finalQuantity: number | string = 0,
  overrides: Partial<WalletReconciliationInput> = {}): WalletReconciliationInput {
  return { walletId, trades, asOf,
    coverage: { walletId, from, through: asOf, tradesComplete: true, inventoryEventsComplete: true, evidence },
    openingInventory: { walletId, at: from, complete: true, positions: [], evidence },
    finalInventory: { walletId, at: asOf, complete: true, positions: [{ ...token, quantity: finalQuantity }], evidence },
    ...overrides };
}

describe("wallet reconciliation — stored observations and evidence", () => {
  it("shows only stored observations when completeness and boundary inventory are unavailable", () => {
    const result = reconcileWalletTrades({ walletId, trades: [trade(0, "BUY", 10, 0.4), trade(1, "SELL", 4, 0.6)], asOf });
    expect(result.status).toBe("observations_only");
    expect(result.inventoryReconciled).toBe(false);
    expect(result.observations).toEqual({ tradeCount: 2, duplicatesSkipped: 0, invalidTrades: 0, buyVolumeUsd: 4, sellVolumeUsd: 2.4 });
    expect(result.positions[0]).toMatchObject({ observedNetShares: 6, quantity: null, grossCostBasisUsd: null,
      realizedPnlGrossUsd: null, realizedPnlNetUsd: null, unrealizedPnlGrossUsd: null, status: "unreconciled" });
    expect(result.positions[0]?.observedTimeline).toMatchObject([
      { buyShares: 10, sellShares: 0, cumulativeShares: 10, order: "exact" },
      { buyShares: 0, sellShares: 4, cumulativeShares: 6, order: "exact" },
    ]);
    expect(result.reasons).toEqual(expect.arrayContaining(["coverage_missing", "opening_inventory_missing", "final_inventory_missing"]));
    expect(result.realizedPnlGrossUsd).toBeNull();
  });
  it("does not fabricate positions or a measured zero P&L for an empty unproven ledger", () => {
    const result = reconcileWalletTrades({ walletId, trades: [], asOf });
    expect(result.positions).toEqual([]);
    expect(result.observations.tradeCount).toBe(0);
    expect(result.realizedPnlGrossUsd).toBeNull();
    expect(result.status).toBe("observations_only");
  });
  it("accepts a verified empty wallet as measured zero", () => {
    const data = input([]);
    data.finalInventory = { walletId, at: asOf, complete: true, positions: [], evidence };
    expect(reconcileWalletTrades(data)).toMatchObject({ status: "reconciled", inventoryReconciled: true, positions: [], realizedPnlNetUsd: 0 });
  });
  it("requires the explicit final observed inventory before granting reconciliation", () => {
    const data = input([trade(0, "BUY", 10, 0.4), trade(1, "SELL", 10, 0.6)]);
    delete data.finalInventory;
    const result = reconcileWalletTrades(data);
    expect(result.inventoryReconciled).toBe(false);
    expect(result.realizedPnlGrossUsd).toBeNull();
    expect(result.reasons).toContain("final_inventory_missing");
  });
  it.each(["tradesComplete", "inventoryEventsComplete"] as const)("refuses incomplete %s evidence", field => {
    const data = input([trade(0, "BUY", 1, 0.4)], 1);
    data.coverage![field] = false;
    expect(reconcileWalletTrades(data).reasons).toContain("coverage_incomplete");
    expect(reconcileWalletTrades(data).realizedPnlGrossUsd).toBeNull();
  });
  it("refuses a final inventory mismatch and unrecorded positive inventory", () => {
    const result = reconcileWalletTrades(input([trade(0, "BUY", 10, 0.4)], 11));
    expect(result.reasons).toContain("final_inventory_mismatch");
    expect(result.positions[0]!.quantity).toBeNull();
    const unrecorded = reconcileWalletTrades(input([], 10));
    expect(unrecorded.inventoryReconciled).toBe(false);
    expect(unrecorded.positions[0]!.grossCostBasisUsd).toBeNull();
  });
  it("does not trust future observations or a stale final boundary", () => {
    const data = input([trade(0, "BUY", 1, 0.4)], 1);
    data.finalInventory!.evidence = { ...evidence, observedAt: "2026-11-22T00:00:00Z" };
    expect(reconcileWalletTrades(data).reasons).toContain("final_inventory_unverified");
    data.finalInventory = { walletId, at: from, complete: true, positions: [], evidence };
    expect(reconcileWalletTrades(data).inventoryReconciled).toBe(false);
  });
  it("does not accept another wallet's boundary or redemption evidence", () => {
    const data = input([trade(0, "BUY", 1, 0.4)], 1);
    data.finalInventory!.walletId = "another-wallet";
    expect(reconcileWalletTrades(data).reasons).toContain("final_inventory_unverified");
    expect(reconcileWalletTrades(data).realizedPnlGrossUsd).toBeNull();
    data.finalInventory!.walletId = walletId;
    data.redemptions = [{ ...token, walletId: "another-wallet", id: "other-redemption", quantity: 1, payoutUsd: 1,
      at: "2026-11-10T00:00:00Z", feeUsd: knownFee(), evidence }];
    expect(reconcileWalletTrades(data).reasons).toContain("redemption_invalid");
    expect(reconcileWalletTrades(data).realizedPnlGrossUsd).toBeNull();
  });
});

describe("wallet reconciliation — FIFO cost, fees and markings", () => {
  it("reconstructs gross and net realized profit from numeric prices and known fees", () => {
    const result = reconcileWalletTrades(input([trade(0, "BUY", 10, 0.4, { feeUsd: knownFee(0.1) }),
      trade(1, "SELL", 10, 0.6, { feeUsd: knownFee(0.2) })]));
    expect(result.status).toBe("reconciled");
    expect(result.realizedPnlGrossUsd).toBe(2);
    expect(result.realizedPnlNetUsd).toBe(1.7);
    expect(result.positions[0]).toMatchObject({ quantity: 0, grossCostBasisUsd: 0, status: "closed", unrealizedPnlGrossUsd: 0 });
  });
  it("uses FIFO across multiple acquisition lots for a partial sale", () => {
    const data = input([trade(0, "BUY", 10, "0.20"), trade(1, "BUY", 10, "0.80"), trade(2, "SELL", 15, "0.50")], 5);
    data.marks = [{ ...token, at: asOf, price: 0.6, evidence }];
    const result = reconcileWalletTrades(data);
    expect(result.status).toBe("reconciled");
    expect(result.positions[0]).toMatchObject({ quantity: 5, grossCostBasisUsd: 4, realizedPnlGrossUsd: 1.5, realizedPnlNetUsd: 1.5,
      unrealizedPnlGrossUsd: -1, status: "open" });
  });
  it("retains proportional acquisition fees and rounding remainders until a lot closes", () => {
    const result = reconcileWalletTrades(input([trade(0, "BUY", 3, "0.1", { feeUsd: knownFee("0.1") }),
      trade(1, "SELL", 1, "0.2"), trade(2, "SELL", 1, "0.2"), trade(3, "SELL", 1, "0.2")]));
    expect(result.realizedPnlGrossUsd).toBeCloseTo(0.3, 14);
    expect(result.realizedPnlNetUsd).toBeCloseTo(0.2, 14);
    expect(result.positions[0]!.grossCostBasisUsd).toBe(0);
  });
  it("does not interpret an opaque fee string, including string zero, as verified USD", () => {
    const buy = trade(0, "BUY", 10, 0.4, { fee: "0", feeUsd: null });
    const result = reconcileWalletTrades(input([buy, trade(1, "SELL", 10, 0.6)]));
    expect(result.inventoryReconciled).toBe(true);
    expect(result.status).toBe("partial");
    expect(result.realizedPnlGrossUsd).toBe(2);
    expect(result.realizedPnlNetUsd).toBeNull();
    expect(result.reasons).toContain("fees_unverified");
  });
  it("refuses a sale without an acquisition cost instead of creating a short position", () => {
    const result = reconcileWalletTrades(input([trade(0, "SELL", 4, 0.6)]));
    expect(result.reasons).toContain("acquisition_cost_missing");
    expect(result.positions[0]).toMatchObject({ observedNetShares: -4, quantity: null, realizedPnlGrossUsd: null, realizedPnlNetUsd: null });
  });
  it("can reconcile a verified opening cost basis without inventing an earlier trade", () => {
    const data = input([trade(0, "SELL", 4, 0.6)], 6);
    data.openingInventory!.positions = [{ ...token, quantity: 10, costBasisUsd: 4, acquisitionFeesUsd: knownFee(0.1) }];
    data.marks = [{ ...token, at: asOf, price: 0.6, evidence }];
    const result = reconcileWalletTrades(data);
    expect(result.positions[0]).toMatchObject({ observedNetShares: -4, quantity: 6, grossCostBasisUsd: 2.4, realizedPnlGrossUsd: 0.8, realizedPnlNetUsd: 0.76 });
    expect(result.observations.tradeCount).toBe(1);
  });
  it("keeps unrealized P&L unavailable without a fresh verified token mark", () => {
    const data = input([trade(0, "BUY", 10, 0.4)], 10);
    const result = reconcileWalletTrades(data);
    expect(result.realizedPnlNetUsd).toBe(0);
    expect(result.unrealizedPnlGrossUsd).toBeNull();
    expect(result.reasons).toContain("mark_missing");
    data.marks = [{ ...token, price: 0.6, at: "2026-11-20T23:00:00Z", evidence }];
    expect(reconcileWalletTrades(data).reasons).toContain("mark_unverified_or_stale");
  });
  it("accepts a genuine zero mark and never replaces it with one", () => {
    const data = input([trade(0, "BUY", 10, 0.4)], 10);
    data.marks = [{ ...token, price: 0, at: asOf, evidence }];
    expect(reconcileWalletTrades(data).unrealizedPnlGrossUsd).toBe(-4);
  });
  it("uses a verified final payout as valuation, never as a fictional redemption", () => {
    const data = input([trade(0, "BUY", 10, 0.4)], 10);
    data.marks = [{ ...token, price: 1, at: from, kind: "final_payout", evidence }];
    expect(reconcileWalletTrades(data).positions[0]).toMatchObject({ quantity: 10, realizedPnlGrossUsd: 0, unrealizedPnlGrossUsd: 6, status: "open" });
  });
  it("refuses conflicting simultaneous marks and ignores a quote for a different token", () => {
    const data = input([trade(0, "BUY", 10, 0.4)], 10);
    data.marks = [{ ...token, tokenId: "2", price: 0.6, at: asOf, evidence }];
    expect(reconcileWalletTrades(data).reasons).toContain("mark_missing");
    data.marks = [{ ...token, price: 0.6, at: asOf, evidence }, { ...token, price: 0.8, at: asOf, evidence }];
    expect(reconcileWalletTrades(data).reasons).toContain("conflicting_marks");
    expect(reconcileWalletTrades(data).unrealizedPnlGrossUsd).toBeNull();
  });
});

describe("wallet reconciliation — actual redemptions", () => {
  it("handles a partial redemption and preserves the remaining cost basis", () => {
    const data = input([trade(0, "BUY", 10, 0.4)], 6);
    data.redemptions = [{ ...token, walletId, id: "redemption-1", quantity: 4, payoutUsd: 4, at: "2026-11-10T00:00:00Z", feeUsd: knownFee(), evidence }];
    data.marks = [{ ...token, price: 1, at: asOf, evidence }];
    expect(reconcileWalletTrades(data).positions[0]).toMatchObject({ quantity: 6, observedNetShares: 10, grossCostBasisUsd: 2.4,
      realizedPnlGrossUsd: 2.4, realizedPnlNetUsd: 2.4, unrealizedPnlGrossUsd: 3.6, status: "open" });
  });
  it("counts an explicitly verified zero payout as a realized loss", () => {
    const data = input([trade(0, "BUY", 10, 0.4)]);
    data.redemptions = [{ ...token, walletId, id: "losing-redemption", quantity: 10, payoutUsd: 0, at: "2026-11-10T00:00:00Z", feeUsd: knownFee(), evidence }];
    expect(reconcileWalletTrades(data)).toMatchObject({ status: "reconciled", realizedPnlGrossUsd: -4, realizedPnlNetUsd: -4 });
  });
  it("deduplicates actual redemption IDs and refuses a conflicting replay", () => {
    const data = input([trade(0, "BUY", 10, 0.4)]);
    const redemption = { ...token, walletId, id: "redemption", quantity: 10, payoutUsd: 10, at: "2026-11-10T00:00:00Z", feeUsd: knownFee(), evidence };
    data.redemptions = [redemption, { ...redemption }];
    expect(reconcileWalletTrades(data).realizedPnlGrossUsd).toBe(6);
    data.redemptions = [redemption, { ...redemption, payoutUsd: 0 }];
    expect(reconcileWalletTrades(data).reasons).toContain("conflicting_redemption");
    expect(reconcileWalletTrades(data).realizedPnlGrossUsd).toBeNull();
  });
  it("refuses unverified redemption evidence and missing redemption fees", () => {
    const data = input([trade(0, "BUY", 10, 0.4)]);
    const redemption = { ...token, walletId, id: "redemption", quantity: 10, payoutUsd: 10, at: "2026-11-10T00:00:00Z", evidence };
    data.redemptions = [redemption];
    expect(reconcileWalletTrades(data).realizedPnlNetUsd).toBeNull();
    data.redemptions = [{ ...redemption, evidence: { ...evidence, sourceId: "" } }];
    expect(reconcileWalletTrades(data).realizedPnlGrossUsd).toBeNull();
  });
});

describe("wallet reconciliation — ordering, identity and invalid rows", () => {
  it("deduplicates fingerprints across row IDs and input permutations", () => {
    const buy = trade(0, "BUY", "10.00", "0.40"), sell = trade(1, "SELL", 10, 0.6);
    const result = reconcileWalletTrades(input([sell, buy, { ...buy, id: "another-db-row", size: 10, price: 0.4 }]));
    expect(result.observations).toMatchObject({ tradeCount: 2, duplicatesSkipped: 1, buyVolumeUsd: 4 });
    expect(result.realizedPnlNetUsd).toBe(2);
  });
  it("refuses an invented FIFO order for equal timestamps with different acquisition prices", () => {
    const sameTime = "2026-11-03T00:00:00Z";
    const result = reconcileWalletTrades(input([trade(0, "BUY", 10, 0.2, { timestamp: sameTime }),
      trade(1, "BUY", 10, 0.8, { timestamp: sameTime }), trade(2, "SELL", 10, 0.5)], 10));
    expect(result.reasons).toContain("ambiguous_event_order");
    expect(result.realizedPnlGrossUsd).toBeNull();
    expect(result.positions[0]?.observedTimeline[0]).toMatchObject({
      order: "grouped",
      tradeCount: 2,
      buyShares: 20,
      cumulativeShares: 20,
    });
  });
  it("uses actual block/log sequence rather than hash or array order for equal timestamps", () => {
    const sameTime = "2026-11-03T00:00:00Z";
    const early = trade(0, "BUY", 10, 0.2, { timestamp: sameTime, block_number: 100, log_index: 1 });
    const late = trade(1, "BUY", 10, 0.8, { timestamp: sameTime, block_number: 100, log_index: 2 });
    const data = input([late, trade(2, "SELL", 10, 0.5), early], 10);
    data.marks = [{ ...token, price: 0.6, at: asOf, evidence }];
    expect(reconcileWalletTrades(data).positions[0]).toMatchObject({ realizedPnlGrossUsd: 3, grossCostBasisUsd: 8 });
  });
  it("preserves microsecond fill identity and order instead of collapsing distinct ledger timestamps", () => {
    const first = trade(0, "BUY", 1, 0.2, { timestamp: "2026-11-03T00:00:00.000001Z" });
    const second = { ...first, price: 0.8, timestamp: "2026-11-03T00:00:00.000002Z" };
    const data = input([second, trade(2, "SELL", 1, 0.5), first], 1);
    data.marks = [{ ...token, price: 0.6, at: asOf, evidence }];
    const result = reconcileWalletTrades(data);
    expect(result.observations).toMatchObject({ tradeCount: 3, duplicatesSkipped: 0 });
    expect(result.positions[0]).toMatchObject({ quantity: 1, realizedPnlGrossUsd: 0.3, grossCostBasisUsd: 0.8 });
    expect(result.reasons).not.toContain("ambiguous_event_order");
  });
  it("deduplicates equal instants across timezone representations and rejects timezone-free dates", () => {
    const buy = trade(0, "BUY", 1, 0.4);
    const data = input([buy, { ...buy, timestamp: "2026-11-02T01:00:00.000+01:00" }, trade(1, "SELL", 1, 0.6)]);
    expect(reconcileWalletTrades(data).observations.duplicatesSkipped).toBe(1);
    data.trades = [{ ...buy, timestamp: "2026-11-02T00:00:00" }];
    expect(reconcileWalletTrades(data).observations.invalidTrades).toBe(1);
  });
  it("keeps separate tokens/outcomes and refuses conflicting token identities", () => {
    const data = input([trade(0, "BUY", 10, 0.4), trade(1, "BUY", 5, 0.6, { token_id: "2", outcome_index: 1, outcome: "B" })], 10);
    data.finalInventory!.positions = [{ ...token, quantity: 10 }, { ...token, tokenId: "2", outcomeIndex: 1, quantity: 5 }];
    const result = reconcileWalletTrades(data);
    expect(result.positions).toHaveLength(2);
    expect(result.inventoryReconciled).toBe(true);
    data.trades = [...data.trades, trade(2, "BUY", 1, 0.5, { token_id: "1", outcome_index: 1 })];
    expect(reconcileWalletTrades(data).reasons).toContain("token_identity_conflict");
  });
  it("does not turn invalid prices, a wrong wallet, or incomplete token identity into totals", () => {
    const rows = [trade(0, "BUY", 1, 2), trade(1, "BUY", 1, 0.4, { wallet_id: "another-wallet" })];
    const result = reconcileWalletTrades(input(rows));
    expect(result.observations.invalidTrades).toBe(2);
    expect(result.observations.buyVolumeUsd).toBeNull();
    expect(result.realizedPnlGrossUsd).toBeNull();
    const missingToken = reconcileWalletTrades(input([trade(0, "BUY", 1, 0.4, { token_id: null })], 1));
    expect(missingToken.reasons).toContain("token_identity_missing");
  });
  it("accepts exponent-form numeric prices while rejecting unsupported precision without truncating it", () => {
    const data = input([trade(0, "BUY", 1, 1e-7), trade(1, "SELL", 1, 2e-7)]);
    expect(reconcileWalletTrades(data).realizedPnlGrossUsd).toBeCloseTo(1e-7, 18);
    data.trades = [trade(0, "BUY", "1.0000000000000000001", 0.4)];
    expect(reconcileWalletTrades(data).observations.invalidTrades).toBe(1);
    data.trades = [trade(0, "BUY", "0.000000000000000001", "0.000000000000000001")];
    expect(reconcileWalletTrades(data).observations.invalidTrades).toBe(1);
  });
  it("does not mutate the caller's stored rows or evidence", () => {
    const data = input([trade(0, "BUY", 1, 0.4), trade(1, "SELL", 1, 0.6)]);
    const original = JSON.stringify(data);
    reconcileWalletTrades(data);
    expect(JSON.stringify(data)).toBe(original);
  });
});

describe("wallet realized returns and risk", () => {
  it("uses disposed FIFO cost including acquisition fees, while both fees reduce P&L", () => {
    const result = reconcileWalletTrades(
      input(
        [
          trade(0, "BUY", 10, 0.4, { feeUsd: knownFee(0.1) }),
          trade(1, "SELL", 4, 0.6, { feeUsd: knownFee(0.08) }),
        ],
        6,
      ),
    );
    expect(result.performance).toMatchObject({
      disposedCostUsd: 1.64,
      closedMarkets: 0,
      winRate: null,
    });
    expect(result.performance?.roi).toBeCloseTo(0.68 / 1.64);
    expect(result.performance?.realizedTimeline[0]).toMatchObject({
      pnlUsd: 0.68,
      cumulativeUsd: 0.68,
    });
  });

  it("counts closed conditions, not individual exits, and measures chronological realized drawdown", () => {
    const other = { condition_id: "0x" + "b".repeat(64), token_id: "2" };
    const result = reconcileWalletTrades(
      input([
        trade(0, "BUY", 10, 0.4),
        trade(1, "SELL", 5, 0.8),
        trade(2, "SELL", 5, 0.8),
        trade(3, "BUY", 10, 0.7, other),
        trade(4, "SELL", 10, 0.3, other),
      ]),
    );
    expect(result.performance).toMatchObject({
      closedMarkets: 2,
      wins: 1,
      losses: 1,
      breakeven: 0,
      winRate: 0.5,
      redeemedMarkets: 0,
      maxRealizedDrawdownUsd: 4,
      roi: 0,
    });
    expect(result.performance?.realizedTimeline.map((r) => r.cumulativeUsd)).toEqual([2, 4, 0]);
  });

  it("declines performance without complete fees, inventory or a disposal", () => {
    expect(
      reconcileWalletTrades({ walletId, asOf, trades: [trade(0, "BUY", 10, 0.4)] }).performance,
    ).toBeNull();
    expect(reconcileWalletTrades(input([trade(0, "BUY", 10, 0.4)], 10)).performance).toBeNull();
    expect(
      reconcileWalletTrades(
        input([trade(0, "BUY", 10, 0.4), trade(1, "SELL", 10, 0.6, { feeUsd: null })]),
      ).performance,
    ).toBeNull();
  });
});
