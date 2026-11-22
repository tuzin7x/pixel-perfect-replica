import { describe, expect, it } from "vitest";
import { terminalWalletNetwork, type NetworkTrade } from "./terminal-wallet-network";

const now = Date.parse("2026-11-21T18:00:00Z");
const condition = `0x${"c".repeat(64)}`;
const address = (wallet: number) => `0x${wallet.toString(16).padStart(40, "0")}`;
const row = (wallet: number, secondsAgo: number, input?: Partial<NetworkTrade>): NetworkTrade => ({
  id: `${wallet}:${secondsAgo}`,
  wallet: { id: `wallet-${wallet}`, address: address(wallet) },
  wallet_id: `wallet-${wallet}`,
  condition_id: condition,
  timestamp: new Date(now - secondsAgo * 1000).toISOString(),
  side: "BUY",
  outcome_index: 0,
  ...input,
});

describe("Terminal observed wallet network", () => {
  it("connects by a canonical common condition and measures same-direction proximity", () => {
    const result = terminalWalletNetwork(
      [
        row(1, 25),
        row(1, 600),
        row(2, 35, { condition_id: condition.toUpperCase() }),
        row(2, 26, { side: "SELL" }),
        row(2, 27, { outcome_index: 1 }),
        row(3, 15, { condition_id: `0x${"d".repeat(64)}` }),
      ],
      now,
    );
    expect(result.walletsObserved).toBe(3);
    expect(result.edges).toHaveLength(1);
    expect(result.edges[0]?.markets[0]).toMatchObject({
      condition,
      proximityMs: 10_000,
    });
    expect(
      [result.edges[0]?.markets[0]?.first.id, result.edges[0]?.markets[0]?.second.id].sort(),
    ).toEqual(["1:25", "2:35"]);
  });

  it("retains shared market evidence with no qualifying timing and drops missing identities or future trades", () => {
    const first = row(1, 15);
    const result = terminalWalletNetwork(
      [
        first,
        first,
        row(2, 18, { side: "SELL" }),
        row(3, -1),
        row(4, 1, { wallet_id: "other" }),
        row(5, 3, { wallet: null }),
      ],
      now,
    );
    expect(result.nodes).toHaveLength(2);
    expect(result.nodes.find((wallet) => wallet.address === address(1))?.count).toBe(1);
    expect(result.edges[0]?.markets[0]?.proximityMs).toBeNull();
    expect(terminalWalletNetwork([first], NaN).walletsObserved).toBe(0);
  });

  it("bounds the graph to twelve wallets while retaining the observed coverage count", () => {
    const result = terminalWalletNetwork(
      Array.from({ length: 15 }, (_, index) => row(index, 30)),
      now,
    );
    expect(result.walletsObserved).toBe(15);
    expect(result.nodes).toHaveLength(12);
    expect(result.edges).toHaveLength(66);
  });
});
