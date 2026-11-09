import { describe, expect, it } from "vitest";
import { bookFromQuote, paperRow, validClosingTick, type EntryBook } from "./value-ledger.server";

const now = Date.parse("2026-11-09T12:00:00Z");
const o = { id: "op", match_id: "m", team1_id: "a", team2_id: "b", picked_team_id: "a", basis: "model", inputs: { probability1: 0.6 } };
const book = (over: Partial<EntryBook> = {}): EntryBook => ({ s1: { ask: 0.52, bid: 0.50 }, s2: { ask: 0.50, bid: 0.48 },
  observedAt: "2026-11-09T11:58:00Z", marketId: "pm", source: "live_book", size1: 300, size2: 200, ...over });

describe("paper entry from a live book", () => {
  it("prices the picked side at its ask with the market fair and depth", () => {
    const r = paperRow(o, book(), now)!;
    expect(r).toMatchObject({ entry_ask: 0.52, entry_bid: 0.50, entry_source: "live_book", entry_ask_size: 300, flag: null, would_bet: true });
    expect(r.market_fair).toBeCloseTo(0.51 / (0.51 + 0.49));
    const r2 = paperRow({ ...o, picked_team_id: "b" }, book(), now)!;
    expect(r2).toMatchObject({ entry_ask: 0.50, entry_ask_size: 200 });
    expect(r2.model_p).toBeCloseTo(0.4);
  });
  it("never uses a book older than 30 min or an unknown side", () => {
    expect(paperRow(o, book({ observedAt: "2026-11-09T11:20:00Z" }), now)).toBeNull();
    expect(paperRow({ ...o, picked_team_id: "x" }, book(), now)).toBeNull();
    expect(paperRow(o, book({ s1: { ask: 0.95, bid: 0.05 } }), now)).toBeNull();
  });
  it("records but never bets a wide book or a big disagreement with the market", () => {
    expect(paperRow(o, book({ s1: { ask: 0.52, bid: 0.45 } }), now)).toMatchObject({ flag: "spread", would_bet: false, kelly_stake: 0 });
    expect(paperRow({ ...o, inputs: { probability1: 0.8 } }, book(), now)).toMatchObject({ flag: "divergence", would_bet: false });
  });
  it("reads only open, tradeable, pre-kickoff quotes", () => {
    const q: any = { status: "open", tradeable: true, capturedAt: "2026-11-09T11:58:00Z", marketId: "pm",
      team1: { ask: 0.52, bid: 0.5, askSize: 300, decimalOdds: 1.92 }, team2: { ask: 0.5, bid: 0.48, askSize: 200, decimalOdds: 2 } };
    expect(bookFromQuote(q, "2026-11-09T13:00:00Z")).toMatchObject({ source: "live_book", size1: 300, s2: { ask: 0.5 } });
    expect(bookFromQuote({ ...q, tradeable: false }, "2026-11-09T13:00:00Z")).toBeNull();
    expect(bookFromQuote(q, "2026-11-09T11:00:00Z")).toBeNull();
    expect(bookFromQuote(undefined, "2026-11-09T13:00:00Z")).toBeNull();
  });
});

describe("closing tick validity", () => {
  const kick = Date.parse("2026-11-09T15:00:00Z");
  it("is after the entry, before the start and at most 30 min before it", () => {
    expect(validClosingTick("2026-11-09T14:50:00Z", "2026-11-09T10:00:00Z", kick)).toBe(true);
    expect(validClosingTick("2026-11-09T14:20:00Z", "2026-11-09T10:00:00Z", kick)).toBe(false); // 40 min early
    expect(validClosingTick("2026-11-09T14:50:00Z", "2026-11-09T14:55:00Z", kick)).toBe(false); // before the entry
    expect(validClosingTick("2026-11-09T15:00:00Z", "2026-11-09T10:00:00Z", kick)).toBe(false); // at the start
    expect(validClosingTick("2026-11-09T14:50:00Z", "2026-11-09T14:50:00Z", kick)).toBe(false); // the entry's own tick
  });
});
