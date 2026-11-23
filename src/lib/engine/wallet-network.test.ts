import { describe, expect, it } from "vitest";
import { walletLinks, type NetFill } from "./wallet-network";

const f = (wallet: string, c: string, o: number, ts: number, side: "BUY" | "SELL" = "BUY", usd = 100): NetFill => ({ wallet, conditionId: c, outcomeIndex: o, side, usd, ts });

describe("walletLinks", () => {
  it("links wallets by shared markets, same side and co-timed fills", () => {
    const fills = [
      f("me", "a", 0, 0), f("me", "b", 1, 1000), f("me", "c", 0, 5000),
      f("x", "a", 0, 30_000), f("x", "b", 1, 2000), f("x", "c", 0, 600_000),
      f("y", "a", 1, 0), f("y", "b", 0, 0),
      f("z", "a", 0, 0),
    ];
    const links = walletLinks("me", fills);
    expect(links.map((l) => l.wallet)).toEqual(["x", "y"]);
    expect(links[0]).toMatchObject({ sharedMarkets: 3, coTimed: 2, sameSideShare: 1 });
    expect(links[1]!.sameSideShare).toBe(0);
  });
  it("treats selling the other outcome as the same direction", () => {
    const links = walletLinks("me", [f("me", "a", 0, 0), f("me", "b", 0, 0), f("x", "a", 1, 10, "SELL"), f("x", "b", 1, 10, "SELL")]);
    expect(links[0]!.sameSideShare).toBe(1);
    expect(links[0]!.coTimed).toBe(2);
  });
});
