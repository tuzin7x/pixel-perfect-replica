import { describe, expect, it } from "vitest";
import { stillPending, type PendingTrade } from "./use-pending-trades";

const p = (o: Partial<PendingTrade> = {}): PendingTrade => ({ id: "x", token: "t1", outcome: "RED", market: "Série", side: "BUY", size: 100, price: 0.5, usd: 50, at: 1_000_000, ...o });

describe("trades before the block", () => {
  it("leaves the list when the on-chain fill of the same token and size arrives", () => {
    expect(stillPending([p()], [{ token: "t1", size: 101, ts: 1_002_000 }], 1_003_000)).toEqual([]);
  });
  it("stays while unconfirmed, never matched by another token or a very different size, and expires after 20 s", () => {
    expect(stillPending([p()], [{ token: "t2", size: 100, ts: 1_002_000 }, { token: "t1", size: 300, ts: 1_002_000 }], 1_005_000)).toHaveLength(1);
    expect(stillPending([p()], [], 1_021_000)).toEqual([]);
  });
});
