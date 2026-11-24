import { describe, expect, it } from "vitest";
import { aggregateBuys, type StoredFill } from "./fast-alerts.server";

const f = (p: Partial<StoredFill>): StoredFill => ({ tx_hash: "0xt", wallet: "0xAA", side: "BUY", condition_id: "0xC", outcome: "RED Canids", size: 100, price: 0.5, usd: 50,
  match_id: "m", block_time: "2026-11-24T20:00:00Z", fetched_at: "2026-11-24T20:00:02Z", ...p });
const teams = new Map([["m", { a: "MEIA NOITE", b: "RED Canids" }]]);

describe("fast alerts: buys of the stored fills", () => {
  it("one buy per (tx, wallet, market), oriented to the fixture's teams, same key as the full path", () => {
    const b = aggregateBuys([f({}), f({ size: 300, usd: 150 }), f({ tx_hash: "0xu", outcome: "MEIA NOITE", usd: 40, size: 80 })], teams);
    expect(b).toHaveLength(2);
    const red = b.find((x) => x.side === "B")!;
    expect(red).toMatchObject({ key: "0xt|0xaa|0xc", usd: 200, shares: 400, wallet: "0xaa" });
    expect(b.find((x) => x.side === "A")!.usd).toBe(40);
  });
  it("leaves sells, redemption prices and non-team markets (totals) to the full path", () => {
    expect(aggregateBuys([f({ side: "SELL" }), f({ price: 0.99 }), f({ outcome: "Over" })], teams)).toEqual([]);
  });
});
