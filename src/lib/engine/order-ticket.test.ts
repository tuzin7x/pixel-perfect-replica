import { describe, expect, it } from "vitest";
import { normalizeBook, ticketPreview } from "./order-ticket";

const raw = { asks: [{ price: "0.99", size: "1000" }, { price: "0.62", size: "20" }, { price: "0.60", size: "10" }], bids: [{ price: "0.55", size: "100" }, { price: "0.58", size: "50" }] };

describe("order ticket preview (simulation)", () => {
  it("orders the book: best ask first, best bid first", () => {
    const b = normalizeBook(raw);
    expect(b.asks.map((l) => l.price)).toEqual([0.6, 0.62, 0.99]);
    expect(b.bids.map((l) => l.price)).toEqual([0.58, 0.55]);
  });
  it("walks the book with the fee, never spending more than the stake", () => {
    const b = normalizeBook(raw);
    const t = ticketPreview(b.asks, b.bids, 10);
    expect(t.bestAsk).toBe(0.6);
    expect(t.spread).toBeCloseTo(0.02);
    expect(t.costUsd).toBeLessThanOrEqual(10 + 1e-9);
    expect(t.levelsUsed).toBe(2);
    expect(t.avgPrice!).toBeGreaterThan(0.6);
    expect(t.slippage!).toBeGreaterThan(0);
    expect(t.payoutUsd).toBeCloseTo(t.shares);
    expect(t.profitIfWinUsd).toBeCloseTo(t.shares - t.costUsd);
  });
  it("stops at the max price and warns; flags missing liquidity and empty books", () => {
    const b = normalizeBook(raw);
    const capped = ticketPreview(b.asks, b.bids, 100, { maxPrice: 0.6 });
    expect(capped.levelsUsed).toBe(1);
    expect(capped.warnings.join(" ")).toMatch(/Preço máximo/);
    const thin = ticketPreview([{ price: 0.6, size: 5 }], [], 100);
    expect(thin.unfilledUsd).toBeGreaterThan(90);
    expect(thin.warnings.join(" ")).toMatch(/Liquidez insuficiente/);
    expect(ticketPreview([], [], 10).warnings.join(" ")).toMatch(/Sem ofertas/);
  });
  it("warns below the minimum order size and on near-resolved markets", () => {
    expect(ticketPreview([{ price: 0.98, size: 100 }], [], 1, { minOrderSize: 5 }).warnings.join(" ")).toMatch(/mínimo|decidido/);
  });
});
