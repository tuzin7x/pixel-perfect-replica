import { describe, expect, it } from "vitest";
import { bootMeanCi, evidenceGate, paperCutReasons } from "./value-ledger";
import { bankState, stopRuleHit } from "./bankrolls";

describe("value track evidence rule", () => {
  it("bootstrap IC95 is deterministic and brackets the mean", () => {
    const xs = Array.from({ length: 200 }, (_, i) => ((i * 37) % 21 - 10) / 100);
    const a = bootMeanCi(xs)!, b = bootMeanCi(xs)!;
    const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
    expect(a).toEqual(b);
    expect(a.lo).toBeLessThanOrEqual(mean);
    expect(a.hi).toBeGreaterThanOrEqual(mean);
    expect(bootMeanCi([0.1])).toBeNull();
  });
  it("needs 150 bets AND the IC95 lower bound above zero", () => {
    expect(evidenceGate({ n: 149, mean: 0.05, lo: 0.02, hi: 0.08 })).toBe("amostra");
    expect(evidenceGate({ n: 150, mean: 0.05, lo: 0.01, hi: 0.08 })).toBe("passou");
    expect(evidenceGate({ n: 150, mean: 0.02, lo: -0.01, hi: 0.05 })).toBe("nao_passou");
  });
});

describe("paperCutReasons", () => {
  const base = { entry_source: "live_book", entry_ask: 0.6, entry_ask_size: 50, flag: null, would_bet: true, edge: 0.05 };
  it("counts the first rule that blocked each candidate", () => {
    const r = paperCutReasons([
      base,
      { ...base, entry_source: "pick_quote" },
      { ...base, entry_ask: 0.75 },
      { ...base, entry_ask_size: 5 },
      { ...base, flag: "spread", would_bet: false },
      { ...base, flag: "divergence", would_bet: false },
      { ...base, flag: "line_against", would_bet: false },
      { ...base, edge: 0.01, would_bet: false },
    ]);
    expect(r).toEqual({ total: 8, bets: 1, oldEntry: 1, oddsBelowMin: 1, shallow: 1, spread: 1, divergence: 1, lineAgainst: 1, lowEdge: 1,
      betsNet: 0, lowEdgeNet: 1 }); // no model_p recorded on these rows: the net rule cannot keep them
  });
});

describe("stop rule", () => {
  it("fires at a 20% drop from the peak", () => {
    const s = bankState("controlada-v2", [
      { stake: 10, outcome: "won", pnl: 10, settledAt: "2026-11-09T01:00:00Z" },
      { stake: 12, outcome: "lost", pnl: -12, settledAt: "2026-11-09T02:00:00Z" },
    ]);
    expect(s.peak).toBe(60);
    expect(stopRuleHit(s)).toBe(true);
  });
});
