import { describe, expect, it } from "vitest";
import {
  DEFAULT_COPY_RULES, REAL_TRADING_ENABLED, firstPriceAfter, realTradingBlockers, simulateCopytrade, summarizeCopies, takerFee,
  type SourceFill,
} from "./copytrade";

const T = Date.UTC(2026, 10, 23, 18);
let n = 0;
const fill = (p: Partial<SourceFill> & { price: number; ts: number }): SourceFill => ({
  id: "f" + ++n, wallet: "0xother", conditionId: "0xc", outcomeIndex: 1, outcome: "B", side: "BUY", size: 100,
  receivedAt: p.ts + 10_000, marketLabel: "Série", matchId: "m1", ...p,
});

describe("copytrade simulation", () => {
  it("uses a fixed stake, never the original size, at the first price after the signal + slippage and fee", () => {
    const src = fill({ wallet: "0xw", price: 0.4, size: 5_000, ts: T });
    const next = fill({ price: 0.41, ts: T + 30_000 });
    const [d] = simulateCopytrade([src], DEFAULT_COPY_RULES, { marketFills: [src, next] });
    expect(d!.state).toBe("simulado");
    expect(d!.price).toBeCloseTo(0.42);
    expect(d!.costUsd).toBe(10);
    expect(d!.shares).toBeCloseTo(10 / (0.42 + takerFee(0.42)));
    expect(d!.delaySec).toBe(30);
  });
  it("a fill before the system received the signal can never be my price", () => {
    const src = fill({ wallet: "0xw", price: 0.4, size: 5_000, ts: T, receivedAt: T + 60_000 });
    const early = fill({ price: 0.39, ts: T + 20_000 });
    expect(firstPriceAfter(src, [src, early], 180)).toBeNull();
    const [d] = simulateCopytrade([src], DEFAULT_COPY_RULES, { marketFills: [src, early] });
    expect(d!.state).toBe("descartado");
    expect(d!.reasons.join(" ")).toMatch(/oportunidade perdida/);
  });
  it("blocks a move already priced in, prices above the cap and exposure above the limits", () => {
    const moved = fill({ wallet: "0xw", price: 0.4, size: 5_000, ts: T });
    const later = fill({ price: 0.47, ts: T + 20_000 });
    expect(simulateCopytrade([moved], DEFAULT_COPY_RULES, { marketFills: [moved, later] })[0]!.reasons.join(" ")).toMatch(/já andou/);
    const pricey = fill({ wallet: "0xw", price: 0.88, size: 5_000, ts: T });
    const p2 = fill({ price: 0.88, ts: T + 20_000 });
    expect(simulateCopytrade([pricey], DEFAULT_COPY_RULES, { marketFills: [pricey, p2] })[0]!.reasons.join(" ")).toMatch(/acima do máximo/);
    const srcs: SourceFill[] = [], all: SourceFill[] = [];
    for (let i = 0; i < 5; i++) { const s = fill({ wallet: "0xw", price: 0.4, size: 5_000, ts: T + i * 60_000 }); srcs.push(s); all.push(s, fill({ price: 0.4, ts: T + i * 60_000 + 15_000 })); }
    const ds = simulateCopytrade(srcs, DEFAULT_COPY_RULES, { marketFills: all });
    expect(ds.filter((d) => d.state === "simulado")).toHaveLength(3); // 3 x US$ 10 = per-match cap of US$ 30
    expect(ds[3]!.reasons.join(" ")).toMatch(/limite por partida/);
  });
  it("ignores original fills below the threshold", () => {
    const small = fill({ wallet: "0xw", price: 0.4, size: 100, ts: T });
    expect(simulateCopytrade([small], DEFAULT_COPY_RULES, { marketFills: [small] })).toHaveLength(0);
  });
  it("settles by the resolved price and follows a sell as an exit of the copied position", () => {
    const buy = fill({ wallet: "0xw", price: 0.4, size: 5_000, ts: T });
    const p1 = fill({ price: 0.4, ts: T + 20_000 });
    const sell = fill({ wallet: "0xw", side: "SELL", price: 0.6, size: 5_000, ts: T + 3_600_000 });
    const p2 = fill({ price: 0.61, ts: T + 3_620_000 });
    const ds = simulateCopytrade([buy, sell], DEFAULT_COPY_RULES, { marketFills: [buy, p1, sell, p2] });
    expect(ds.map((d) => d.state)).toEqual(["simulado", "saida_simulada"]);
    expect(ds[1]!.profitUsd!).toBeGreaterThan(0);
    const s = summarizeCopies(ds);
    expect(s.settled).toBe(1);
    expect(s.profitUsd).toBeCloseTo(ds[1]!.profitUsd!);
    const resolved = fill({ price: 0.99, ts: T + 7_200_000 });
    const only = simulateCopytrade([buy], DEFAULT_COPY_RULES, { marketFills: [buy, p1, resolved] });
    expect(only[0]!.result).toBe("won");
    expect(only[0]!.profitUsd).toBeCloseTo(only[0]!.shares! - 10);
  });
  it("a sell without a copied position is not a short", () => {
    const sell = fill({ wallet: "0xw", side: "SELL", price: 0.6, size: 5_000, ts: T });
    expect(simulateCopytrade([sell], DEFAULT_COPY_RULES, { marketFills: [sell] })[0]!.state).toBe("descartado");
  });
});

describe("real trading eligibility", () => {
  it("is blocked by Polymarket's geoblock and allowed from a permitted country with an account", () => {
    expect(REAL_TRADING_ENABLED).toBe(true);
    const r = realTradingBlockers({ geoblocked: true, country: "BR", accountConnected: true });
    expect(r.join(" ")).toMatch(/close-only/);
    expect(realTradingBlockers({ geoblocked: false, country: "CO", accountConnected: true })).toEqual([]);
    expect(realTradingBlockers({ geoblocked: false, country: "CO", accountConnected: false }).length).toBe(1);
  });
});
