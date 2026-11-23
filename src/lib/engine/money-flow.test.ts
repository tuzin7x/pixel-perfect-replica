import { describe, expect, it } from "vitest";
import { summarizeMoneyFlow, split } from "./money-flow";
import type { IntegrityInput, IntegrityTrade } from "./match-integrity";

const T0 = Date.parse("2026-11-23T12:00:00Z");
const S = "0x" + "1".repeat(64), M1 = "0x" + "2".repeat(64);
let n = 0;
const fill = (p: Partial<IntegrityTrade>): IntegrityTrade => ({ id: String(n++), wallet: "0xw1", conditionId: S, side: "BUY", outcomeIndex: 0, size: 100, price: 0.5, ts: T0, ...p });
const base = (trades: IntegrityTrade[]): IntegrityInput => ({
  matchId: "m", teamA: "Alpha", teamB: "Beta", kickoffMs: T0 + 3_600_000, trades,
  markets: [
    { conditionId: S, kind: "series", label: "Alpha vs Beta (BO3)", outcomeSide: ["A", "B"] },
    { conditionId: M1, kind: "map", mapNumber: 1, label: "Map 1", outcomeSide: ["A", "B"] },
  ],
});

describe("summarizeMoneyFlow", () => {
  it("credits buys of A and sells of B to A, and names the leader", () => {
    const f = summarizeMoneyFlow(base([
      fill({ size: 2000, price: 0.5 }), // BUY A: 1000 to A
      fill({ outcomeIndex: 1, side: "SELL", size: 2000, price: 0.5, wallet: "0xw2" }), // SELL B: 1000 to A
      fill({ outcomeIndex: 1, size: 1000, price: 0.5, wallet: "0xw3" }), // BUY B: 500 to B
    ]), T0 + 60_000);
    expect(f.overall.A).toBe(2000);
    expect(f.overall.B).toBe(500);
    expect(f.overall.leader).toBe("A");
    expect(f.headline).toContain("80%");
    expect(f.headline).toContain("Alpha");
  });
  it("ignores fills not yet known at asOf and resolved-price fills", () => {
    const f = summarizeMoneyFlow(base([fill({ ts: T0 + 120_000 }), fill({ price: 0.99, size: 5000 })]), T0 + 60_000);
    expect(f.fills).toBe(0);
    expect(f.headline).toContain("Pouco dinheiro");
  });
  it("splits recent windows and flags a recent flow against the accumulated one", () => {
    const old = fill({ size: 10_000, price: 0.5, ts: T0 }); // 5000 to A, 1 h before asOf
    const recent = fill({ outcomeIndex: 1, size: 4000, price: 0.5, ts: T0 + 3_590_000, wallet: "0xw9" }); // 2000 to B, 10 s before
    const f = summarizeMoneyFlow(base([old, recent]), T0 + 3_600_000);
    expect(f.windows.map((w) => w.split.total)).toEqual([2000, 2000, 2000]);
    expect(f.lines[0]).toContain("o contrário do fluxo acumulado");
    const w9 = f.wallets.find((w) => w.wallet === "0xw9")!;
    expect(w9.stance).toBe("contrariou");
    expect(f.wallets.find((w) => w.wallet === "0xw1")!.stance).toBe("acompanhou");
  });
  it("orders markets series first, then maps, and reports a map leader", () => {
    const f = summarizeMoneyFlow(base([fill({ conditionId: M1, size: 3000 }), fill({ size: 200 })]), T0 + 60_000);
    expect(f.markets.map((m) => m.label)).toEqual(["Alpha vs Beta (BO3)", "Map 1"]);
    expect(f.lines.some((l) => l.startsWith("No Map 1"))).toBe(true);
  });
  it("needs a 60% share to call a leader", () => {
    expect(split(55, 45).leader).toBeNull();
    expect(split(60, 40).leader).toBe("A");
    expect(split(0, 0).total).toBe(0);
  });
});
