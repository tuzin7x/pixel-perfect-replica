import { describe, expect, it } from "vitest";
import { fixPaperEntryNow, fixPaperResults } from "./fix-paper";
import { recentBigBuys } from "./elite-entries";
import type { IntegrityInput, IntegrityTrade } from "./match-integrity";

let n = 0;
const t = (p: Partial<IntegrityTrade>): IntegrityTrade => ({ id: String(n++), wallet: "0xA", conditionId: "s", side: "BUY", outcomeIndex: 0, size: 100, price: 0.4, ts: 1000, ...p });
const input = (trades: IntegrityTrade[]): IntegrityInput => ({ matchId: "m", teamA: "Alpha", teamB: "Beta", kickoffMs: 0, trades,
  markets: [{ conditionId: "s", kind: "series", label: "Série (ML)", outcomeSide: ["A", "B"] }] });

describe("fix paper + elite candidates", () => {
  it("enters on the side at the last price + 1¢ with fee; skips above 95¢", () => {
    const e = fixPaperEntryNow(input([t({ price: 0.4, ts: 1 }), t({ outcomeIndex: 1, price: 0.55, ts: 2 })]), "A", 10);
    expect(e).toMatchObject({ team: "Alpha", price: 0.46, stakeUsd: 10 });
    expect(e!.feeUsd).toBeCloseTo((10 / 0.46) * 0.05 * 0.46 * 0.54, 4);
    expect(fixPaperEntryNow(input([t({ price: 0.97, ts: 1 })]), "A", 10)).toBeNull();
  });
  it("settles from the official winner; ROI and hit rate", () => {
    const r = fixPaperResults([
      { matchId: "a", side: "A", price: 0.5, stakeUsd: 10, feeUsd: 0.25 },
      { matchId: "b", side: "B", price: 0.5, stakeUsd: 10, feeUsd: 0.25 },
      { matchId: "c", side: "A", price: 0.5, stakeUsd: 10, feeUsd: 0.25 },
    ], [{ matchId: "a", status: "finished", winner: "A" }, { matchId: "b", status: "finished", winner: "A" }, { matchId: "c", status: "live", winner: null }]);
    expect(r).toMatchObject({ entries: 3, settled: 2, won: 1, hitRate: 0.5 });
    expect(r.profit).toBeCloseTo(10 - 0.25 - 10.25);
  });
  it("big buys: one per wallet per transaction, US$ 300+, no settlement prices", () => {
    const c = recentBigBuys(input([t({ txHash: "0x1", size: 500, price: 0.4, ts: 900 }), t({ txHash: "0x1", size: 500, price: 0.4, ts: 950 }), t({ txHash: "0x2", size: 100, ts: 950 }), t({ txHash: "0x3", size: 1000, price: 0.99, ts: 950 })]), 1000);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ usd: 400, side: "A", market: "Série (ML)" });
  });
});
