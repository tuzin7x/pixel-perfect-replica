import { describe, expect, it } from "vitest";
import { flowWindowRows, marketOutcomeFlows, type FlowTrade } from "./terminal-market-flow";
const cutoff = Date.parse("2026-11-21T18:00:00Z");
const row = (mins: number, overrides: Partial<FlowTrade> = {}): FlowTrade => ({
  condition_id: "condition-1",
  timestamp: new Date(cutoff - mins * 60_000).toISOString(),
  side: "BUY",
  value_usd: 15,
  outcome_index: 0,
  outcome: "FURIA",
  ...overrides,
});
describe("Terminal market flows", () => {
  it("cuts 15m, 1h, 24h and stored lifetime at a fixed observation time", () => {
    const trades = [-1, 15, 16, 60, 1440, 1500].map((m) => row(m));
    expect(
      (["15m", "1h", "24h", "total"] as const).map(
        (win) => flowWindowRows(trades, win, cutoff).length,
      ),
    ).toEqual([1, 3, 4, 5]);
  });
  it("keeps sides and conditions separate even if result index is reused", () => {
    const data = marketOutcomeFlows([
      row(1),
      row(2, { side: "SELL", value_usd: 6 }),
      row(3, { condition_id: "other", outcome: "G2" }),
    ]);
    expect(data).toMatchObject({ buys: 30, sells: 6, net: 24, count: 3 });
    expect(data.outcomes).toMatchObject([
      { label: "FURIA", net: 9 },
      { label: "G2", net: 15 },
    ]);
  });
  it("does not attach one team's label to conflicting rows or hide invalid volume", () => {
    expect(marketOutcomeFlows([row(1), row(2, { outcome: "G2", value_usd: null })])).toMatchObject({
      buys: null,
      net: null,
      outcomes: [{ label: null }],
    });
  });
  it("measures observed concentration and the largest fill without imputing wallet identity", () => {
    const rows = [40, 30, 20, 10].map((value_usd, index) =>
      row(index, { wallet_id: "wallet-" + index, value_usd, side: index ? "BUY" : "SELL" }),
    );
    expect(marketOutcomeFlows(rows)).toMatchObject({
      gross: 100,
      net: 20,
      top3WalletShare: 0.9,
      largestTrade: { usd: 40, side: "SELL" },
    });
    expect(marketOutcomeFlows([...rows, row(1, { wallet_id: null })]).top3WalletShare).toBeNull();
  });
});
