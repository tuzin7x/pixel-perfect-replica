import { describe, expect, it } from "vitest";
import { clvNet, edgeNet, paperClvSummary, paperCutReasons, wouldBetNet } from "./value-ledger";

// p = 0,56 at ask 0,52: gross edge 7,7%, net edge 0,56 / (0,52 + 0,05·0,52·0,48) - 1 = 4,4% -> both rules bet.
// p = 0,545 at ask 0,52: gross 4,8% (gross rule bets), net 2,0% -> the net rule does not.
const row = (over: object = {}) => ({ model_p: 0.56, entry_ask: 0.52, entry_bid: 0.5, market_fair: 0.5, flag: null as string | null,
  entry_policy: "first_sight", line_move: null, ...over });

describe("display-only net rule (wouldBetNet)", () => {
  it("needs edgeNet >= 3% plus the same spread and divergence guards", () => {
    expect(edgeNet(0.56, 0.52)!).toBeGreaterThan(0.03);
    expect(wouldBetNet(row())).toBe(true);
    expect(edgeNet(0.545, 0.52)!).toBeLessThan(0.03);
    expect(wouldBetNet(row({ model_p: 0.545 }))).toBe(false);
    expect(wouldBetNet(row({ entry_bid: 0.46 }))).toBe(false);          // spread 0,06 > 0,05
    expect(wouldBetNet(row({ market_fair: 0.38 }))).toBe(false);        // 18 pp from the market
    expect(wouldBetNet(row({ market_fair: null }))).toBe(false);        // no fair = divergence
    expect(wouldBetNet(row({ flag: "spread" }))).toBe(false);           // a recorded flag is never a bet
    expect(wouldBetNet(row({ model_p: null }))).toBe(false);
  });
  it("applies the line guard only to late-window entries, like the gross rule", () => {
    expect(wouldBetNet(row({ line_move: -0.03 }))).toBe(true);
    expect(wouldBetNet(row({ line_move: -0.03, entry_policy: "late_window" }))).toBe(false);
    expect(wouldBetNet(row({ line_move: -0.01, entry_policy: "late_window" }))).toBe(true);
  });
  it("summary: net counter and net CLV of the wouldBetNet entries, official series only", () => {
    const base = { would_bet: true, outcome: "won", entry_source: "live_book", closing_fair: 0.55 };
    const s = paperClvSummary([
      { ...base, ...row(), clv: 0.55 / 0.52 - 1 },
      { ...base, ...row({ model_p: 0.545 }), clv: 0.55 / 0.52 - 1 },     // gross bet only
      { ...base, ...row(), clv: null, closing_fair: null },               // net bet without close yet
      { ...base, ...row({ entry_policy: "late_window" }), clv: 0.01 },
    ]);
    expect(s.bets.n).toBe(2);
    expect(s.net.entries).toBe(2);
    expect(s.net.n).toBe(1);
    expect(s.net.mean).toBeCloseTo(clvNet(0.52, 0.55)!, 12);
    expect(s.late.net.entries).toBe(1);
  });
  it("cut reasons split the gross bets by the net rule", () => {
    const c = { entry_source: "live_book", entry_ask_size: 100, would_bet: true, edge: 0.077 };
    const r = paperCutReasons([{ ...c, ...row() }, { ...c, ...row({ model_p: 0.545 }), edge: 0.048 }]);
    expect(r).toMatchObject({ bets: 2, betsNet: 1, lowEdgeNet: 1 });
  });
});
