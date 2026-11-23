import { describe, expect, it } from "vitest";
import {
  selectRotatingWalletMarkets, WALLET_ROTATION_MS,
  WALLET_PINNED_MARKETS, WALLET_MARKETS_PER_ROUND,
} from "./wallet-market-rotation";

const ids = Array.from({ length: 20 }, (_, i) => "0x" + i.toString(16).padStart(64, "0"));
const games = ids.map((marketId) => ({ marketId }));

describe("market rotation", () => {
  it("retains top two markets and rotates other slots across all discovered markets", () => {
    const selections = Array.from({ length: 6 }, (_, i) =>
      selectRotatingWalletMarkets(games, i * WALLET_ROTATION_MS));
    for (const selected of selections) {
      expect(selected).toHaveLength(WALLET_MARKETS_PER_ROUND);
      expect(selected.slice(0, WALLET_PINNED_MARKETS)).toEqual(ids.slice(0, WALLET_PINNED_MARKETS));
      expect(new Set(selected).size).toBe(selected.length);
    }
    expect(new Set(selections.flat())).toEqual(new Set(ids));
  });
  it("does not invent invalid conditions and handles small samples", () => {
    expect(selectRotatingWalletMarkets([...games.slice(0, 3), { marketId: "garbage" }], 0)).toEqual(ids.slice(0,3));
    expect(selectRotatingWalletMarkets([], 0)).toEqual([]);
    expect(selectRotatingWalletMarkets([...games.slice(0, 3), ...games.slice(0, 3)], 0)).toEqual(ids.slice(0,3));
  });
  it("is stable within each five minute bucket", () => {
    expect(selectRotatingWalletMarkets(games, 5 * WALLET_ROTATION_MS))
      .toEqual(selectRotatingWalletMarkets(games, 5 * WALLET_ROTATION_MS + WALLET_ROTATION_MS-1));
  });
});
