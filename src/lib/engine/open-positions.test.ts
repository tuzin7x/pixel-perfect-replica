import { describe, expect, it } from "vitest";
import { parseOpenPositions, sellLimit } from "./open-positions";

const row = (over: Record<string, unknown> = {}) => ({
  status: "OPEN", current_size: 10, token_id: "1234567890123", condition_id: "0xABC", title: "Counter-Strike: A vs B - Map 2 Winner",
  event_slug: "cs2-a-b-2026-11-24", outcome: " A", avg_price: 0.5, current_price: 0.6, current_value: 6, total_cost_usdc: 5, total_pnl: 1, ...over,
});

describe("open positions", () => {
  it("keeps open CS2 positions, biggest first, with P&L", () => {
    const out = parseOpenPositions({ data: [row(), row({ token_id: "9999999999999", current_value: 20 })] });
    expect(out.map((p) => p.tokenId)).toEqual(["9999999999999", "1234567890123"]);
    expect(out[1]).toMatchObject({ title: "A vs B - Map 2 Winner", outcome: "A", conditionId: "0xabc", pnlUsd: 1, pnlPct: 0.2 });
  });
  it("drops closed, redeemable, dust and non-CS2 positions", () => {
    expect(parseOpenPositions({ data: [
      row({ status: "REDEEMABLE" }), row({ current_size: 0.001 }), row({ title: "Bitcoin Up or Down", event_slug: "btc-updown-5m-1" }), row({ token_id: "x" }),
    ] })).toEqual([]);
    expect(parseOpenPositions(null)).toEqual([]);
  });
  it("sells at the best bid less the slack, never below 1¢", () => {
    expect(sellLimit(0.55)).toBe(0.53);
    expect(sellLimit(0.02)).toBe(0.01);
    expect(sellLimit(null)).toBeNull();
  });
});
