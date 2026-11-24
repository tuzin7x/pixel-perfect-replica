import { describe, expect, it } from "vitest";
import { mergeLiveRow } from "./live-trades-feed";

const row = (p: Record<string, unknown> = {}) => ({ tx_hash: "0xt", wallet: "0xAB", token_id: "77", side: "BUY", condition_id: "0xC", outcome: "RED", size: 100, usd: 45, price: 0.45,
  block_time: "2026-11-24T23:00:00Z", match_id: "m", ...p });

describe("realtime row into the trades feed", () => {
  it("appears at once on top, with the market name of the same market already listed", () => {
    const listed = [{ id: "x", condition: "0xc", market: "Counter-Strike: A vs B (BO3)", match: "A x B", usd: 10, size: 20, ts: 1 }] as never[];
    const out = mergeLiveRow(listed, row()) as any[];
    expect(out[0]).toMatchObject({ id: "0xt|0xab|BUY|77", usd: 45, price: 0.45, market: "Counter-Strike: A vs B (BO3)", outcome: "RED" });
    expect(out).toHaveLength(2);
  });
  it("several fills of the same order add up (same id as the server aggregation)", () => {
    const one = mergeLiveRow([], row()) as any[];
    const two = mergeLiveRow(one as never[], row({ size: 100, usd: 47 })) as any[];
    expect(two).toHaveLength(1);
    expect(two[0].usd).toBe(92);
    expect(two[0].price).toBeCloseTo(0.46);
  });
});
