import { describe, expect, it } from "vitest";
import { missingOppColumns, paperRow, type EntryBook } from "./value-ledger.server";
import { v3MarketFair } from "@/lib/engine/bankrolls";

// Bank manager round 2 (migration 0130): the paper entry also freezes the other side of the same book.
const now = Date.parse("2026-11-09T12:00:00Z");
const o = { id: "op", match_id: "m", team1_id: "a", team2_id: "b", picked_team_id: "a", basis: "model", inputs: { probability1: 0.6 } };
const book = (over: Partial<EntryBook> = {}): EntryBook => ({
  s1: { ask: 0.52, bid: 0.50 }, s2: { ask: 0.50, bid: 0.48 },
  observedAt: "2026-11-09T11:58:00Z", marketId: "pm", source: "live_book", size1: 300, size2: 200, ...over,
});

describe("paper entry: other side of the same book", () => {
  it("stores the opposite side, consistent with the recorded market fair", () => {
    const r = paperRow(o, book(), now)!;
    expect(r).toMatchObject({ entry_opp_ask: 0.5, entry_opp_bid: 0.48 });
    expect(v3MarketFair({ ask: r.entry_ask, bid: r.entry_bid, oppAsk: r.entry_opp_ask, oppBid: r.entry_opp_bid })).toBeCloseTo(r.market_fair!, 12);
    const r2 = paperRow({ ...o, picked_team_id: "b" }, book(), now)!;
    expect(r2).toMatchObject({ entry_opp_ask: 0.52, entry_opp_bid: 0.5 });
    expect(v3MarketFair({ ask: r2.entry_ask, bid: r2.entry_bid, oppAsk: r2.entry_opp_ask, oppBid: r2.entry_opp_bid })).toBeCloseTo(r2.market_fair!, 12);
  });
  it("no opposite side when it is not executable (no market fair either)", () => {
    const r = paperRow(o, book({ s2: { ask: 0.7, bid: 0.3 } }), now)!;
    expect(r.market_fair).toBeNull();
    expect(r).toMatchObject({ entry_opp_ask: null, entry_opp_bid: null });
  });
  it("recognises the pre-0130 schema error so the insert retries without the columns", () => {
    expect(missingOppColumns({ code: "PGRST204", message: "Could not find the 'entry_opp_ask' column of 'value_bets_paper' in the schema cache" })).toBe(true);
    expect(missingOppColumns({ code: "23514", message: "value_bet_paper_stale_quote" })).toBe(false);
    expect(missingOppColumns(null)).toBe(false);
  });
});
