import { describe, expect, it } from "vitest";
import { askDepth, executableBookSide, type CLOBBook } from "./market-data";
import { tickDraft } from "../odds-ticks.server";

const NOW = Date.parse("2026-11-09T12:00:00Z");
const book: CLOBBook = {
  asset_id: "tok", timestamp: String(NOW - 60_000), min_order_size: "5",
  // Descending like the live CLOB; a 2-share dust ask below the best usable one.
  asks: [{ price: "0.60", size: "900" }, { price: "0.58", size: "300" }, { price: "0.57", size: "200" },
    { price: "0.56", size: "100" }, { price: "0.55", size: "50" }, { price: "0.54", size: "2" }],
  bids: [{ price: "0.53", size: "400" }],
} as CLOBBook;

describe("book depth (shares up to ask + 1 c / + 2 c)", () => {
  it("accumulates every ask level up to the cap, best level included", () => {
    const lv = [{ price: 0.55, size: 50 }, { price: 0.56, size: 100 }, { price: 0.57, size: 200 }, { price: 0.6, size: 900 }];
    expect(askDepth(lv, 0.55, 1)).toBe(150);
    expect(askDepth(lv, 0.55, 2)).toBe(350);
    expect(askDepth(lv, 0.55, 0)).toBe(50);
    expect(askDepth([], 0.55, 2)).toBe(0);
  });
  it("executableBookSide reports depth next to the best ask (dust below it counts as real liquidity)", () => {
    const q = executableBookSide(book, "tok", NOW)!;
    expect(q.side.ask).toBe(0.55);
    expect(q.side.askSize).toBe(50);
    expect(q.side.depth1c).toBe(152);   // 2 (0,54) + 50 (0,55) + 100 (0,56)
    expect(q.side.depth2c).toBe(352);   // + 200 (0,57)
  });
  it("odds ticks store size and depth of both sides (nullable when unknown)", () => {
    const m = { id: "m1", team1_id: "a", team2_id: "b", scheduled_at: "2026-11-09T14:00:00Z" };
    const q: any = { matchId: "m1", status: "open", resolved: false, marketId: "pm", marketUrl: "u", capturedAt: "2026-11-09T12:00:00Z",
      team1: { ask: 0.55, bid: 0.53, askSize: 50, depth1c: 152, depth2c: 352 }, team2: { ask: 0.47, bid: 0.45, askSize: 80 },
      tradeable: true, liquidity: "tradeable" };
    expect(tickDraft(m, q)).toMatchObject({ team1_ask_size: 50, team1_depth_1c: 152, team1_depth_2c: 352,
      team2_ask_size: 80, team2_depth_1c: null, team2_depth_2c: null });
  });
});
