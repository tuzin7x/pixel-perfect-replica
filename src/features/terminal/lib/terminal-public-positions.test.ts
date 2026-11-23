import { describe, expect, it } from "vitest";
import {
  validatePublicPositionInput, parsePublicPositionPage,
  interpretPublicPositionSnapshot, type PublicPositionSnapshot,
} from "./terminal-public-positions";

const wallet = "0x" + "a".repeat(40);
const condition = "0x" + "b".repeat(64);
const row = (index: number, currentSize: number, overrides: Record<string, unknown> = {}) => ({
  proxy_wallet: wallet, condition_id: condition,
  outcome_index: index, outcome: index === 0 ? "WBT" : "Phantom",
  token_id: String(index + 101), current_size: currentSize,
  current_value: currentSize / 2, status: "OPEN", redeemable: false, ...overrides,
});
const page = (data: unknown[], hasMore = false, cursor: string | null = null) => ({
  data, pagination: { has_more: hasMore, next_cursor: cursor, limit: 100 },
});
const snapshot = (positions: PublicPositionSnapshot["positions"], status: PublicPositionSnapshot["status"] = "complete"): PublicPositionSnapshot => ({
  wallet, conditionId: condition, checkedAt: "2026-11-22T15:00:00Z",
  status, pagesRead: 1, reason: status === "partial" ? "incomplete" : null, positions,
});

describe("Polymarket v2 public holdings", () => {
  it("validates exact wallet+market anchors, never arbitrary URLs", () => {
    expect(validatePublicPositionInput({ wallet: wallet.toUpperCase().replace("0X","0x"), conditionId: condition }))
      .toEqual({ wallet, conditionId: condition });
    expect(() => validatePublicPositionInput({ wallet: "evil", conditionId: condition })).toThrow();
    expect(() => validatePublicPositionInput({ wallet, conditionId: "https://evil.example" })).toThrow();
  });
  it("parses a v2 envelope with independently identified outcome tokens", () => {
    const got = parsePublicPositionPage(page([row(0, 4000), row(1, 3500)]), wallet, condition);
    expect(got.incomplete).toBe(false);
    expect(got.hasMore).toBe(false);
    expect(got.positions).toMatchObject([
      { outcomeIndex: 0, outcome: "WBT", currentShares: 4000, tokenId: "101" },
      { outcomeIndex: 1, outcome: "Phantom", currentShares: 3500, tokenId: "102" },
    ]);
  });
  it("does not treat a mismatched wallet, missing size or unknown outcome index as an empty position", () => {
    for (const bad of [
      row(0, 100, { proxy_wallet: "0x" + "c".repeat(40) }),
      row(0, 100, { condition_id: "0x" + "c".repeat(64) }),
      row(999, 100),
      row(0, 100, { current_size: null }),
    ]) {
      const got = parsePublicPositionPage(page([bad]), wallet, condition);
      expect(got.incomplete).toBe(true);
      expect(got.positions).toEqual([]);
    }
  });
  it("rejects missing pagination or non-v2 envelopes", () => {
    expect(() => parsePublicPositionPage([row(0, 100)], wallet, condition)).toThrow();
    expect(() => parsePublicPositionPage({ data: [row(0, 100)] }, wallet, condition)).toThrow();
    expect(parsePublicPositionPage(page([], true), wallet, condition).incomplete).toBe(true);
  });
  it("distinguishes contemporaneous two-sided holdings from a proven historic hedge", () => {
    const rows = parsePublicPositionPage(page([row(0, 4000), row(1, 3500)]), wallet, condition).positions;
    const context = interpretPublicPositionSnapshot(snapshot(rows), 0, 1);
    expect(context).toMatchObject({
      kind: "dual_holdings", soldShares: 4000, boughtShares: 3500,
      soldOutcome: "WBT", boughtOutcome: "Phantom",
    });
    expect(context.detail).toMatch(/possibilidade, não uma conclusão/);
  });
  it("distinguishes one-side holdings and zero current holdings", () => {
    const bought = parsePublicPositionPage(page([row(1, 3000)]), wallet, condition).positions;
    expect(interpretPublicPositionSnapshot(snapshot(bought), 0, 1).kind).toBe("bought_only");
    expect(interpretPublicPositionSnapshot(snapshot([]), 0, 1).kind).toBe("neither");
  });
  it("fails closed on partial coverage, redeemable positions and invalid indexes", () => {
    const rows = parsePublicPositionPage(page([row(1, 3000)]), wallet, condition).positions;
    expect(interpretPublicPositionSnapshot(snapshot(rows, "partial"), 0, 1).kind).toBe("inconclusive");
    expect(interpretPublicPositionSnapshot(snapshot(rows), 0, 0).kind).toBe("inconclusive");
    const claimable = parsePublicPositionPage(page([row(0, 100, { redeemable: true })]), wallet, condition).positions;
    expect(interpretPublicPositionSnapshot(snapshot(claimable), 0, 1).kind).toBe("redeemable");
  });
});
