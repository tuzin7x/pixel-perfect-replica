import { describe, expect, it } from "vitest";
import { normCdf, walletEdge, type EdgeFill } from "./wallet-edge";

const buy = (c: string, o: number, price: number, size = 100): EdgeFill => ({ conditionId: c, outcomeIndex: o, side: "BUY", size, price });

describe("walletEdge", () => {
  it("aggregates fills per market/outcome with cost-weighted price and counts unresolved as pending", () => {
    const e = walletEdge([buy("a", 0, 0.4, 100), buy("a", 0, 0.6, 100), buy("b", 1, 0.5)], (c) => (c === "a" ? "won" : null));
    expect(e.n).toBe(1);
    expect(e.pending).toBe(1);
    expect(e.impliedMean).toBeCloseTo(0.5);
    expect(e.hitRate).toBe(1);
    expect(e.verdict).toBe("amostra_pequena");
  });
  it("ignores sells and settled-price entries", () => {
    const e = walletEdge([{ ...buy("a", 0, 0.5), side: "SELL" }, buy("b", 0, 0.99)], () => "won");
    expect(e.n).toBe(0);
  });
  it("calls a fair-priced bettor compatible", () => {
    const fills: EdgeFill[] = [];
    for (let i = 0; i < 40; i++) fills.push(buy("m" + i, 0, 0.5));
    const e = walletEdge(fills, (c) => (Number(c.slice(1)) % 2 === 0 ? "won" : "lost"), 50);
    expect(e.hitRate).toBe(0.5);
    expect(e.verdict).toBe("compativel");
    expect(e.roiToResolution).toBeCloseTo(0);
  });
  it("flags an unusual edge only after the Bonferroni correction", () => {
    const fills: EdgeFill[] = [];
    for (let i = 0; i < 40; i++) fills.push(buy("m" + i, 0, 0.4));
    const resolve = (c: string) => (Number(c.slice(1)) < 32 ? "won" as const : "lost" as const); // 80% vs 40%
    const one = walletEdge(fills, resolve, 1);
    expect(one.verdict).toBe("acima_do_preco");
    expect(one.ci95![0]).toBeGreaterThan(0);
    const many = walletEdge(fills.slice(0, 20), (c) => (Number(c.slice(1)) < 13 ? "won" : "lost"), 1_000_000);
    expect(many.verdict).toBe("compativel");
  });
  it("normal CDF is accurate", () => {
    expect(normCdf(0)).toBeCloseTo(0.5, 6);
    expect(normCdf(1.96)).toBeCloseTo(0.975, 3);
    expect(normCdf(-1.96)).toBeCloseTo(0.025, 3);
  });
});
