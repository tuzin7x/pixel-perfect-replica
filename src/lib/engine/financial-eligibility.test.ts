import { describe, expect, it } from "vitest";
import { FIN_GRID, FIN_PRIMARY, financialEligibility, financialLabel, oddBand, parseFinVerdict, type FinInput } from "./financial-eligibility";
import { takerFeePerShare } from "./value-ledger";

const start = "2026-11-15T15:00:00Z";
/** Picked side at ask 0,57 (odd 1,7544), other side 0,45/0,43: fair 0,56; model 66%: divergence 10 pp. */
const ok: FinInput = {
  basis: "model", probability: 0.66,
  side: { ask: 0.57, bid: 0.55, askSize: 100 }, other: { ask: 0.45, bid: 0.43 },
  marketVerified: true, marketStart: start, fixtureStart: start,
};
const v = (o: Partial<FinInput>) => financialEligibility({ ...ok, ...o });

describe("fin-v1 financial eligibility (pre-registered 2026-11-14)", () => {
  it("the Polymarket sports taker fee is the documented one: 100 shares at 0,50 pay US$ 1,25", () => {
    expect(100 * takerFeePerShare(0.5)).toBeCloseTo(1.25, 10);
    expect(100 * takerFeePerShare(0.3)).toBeCloseTo(1.05, 10);                       // docs table: 0,30 -> US$ 1,05 per 100 shares
  });

  it("a qualified pick at odd >= 1,60 with net edge after the 3 pp haircut is an entry, with every number frozen", () => {
    const r = v({});
    expect(r).toMatchObject({ version: "fin-v1", eligible: true, reasons: [], params: FIN_PRIMARY.id, odd: 1.7544, band: "1_60_1_80", spread: 0.02, askUsd: 57, fair: 0.56 });
    expect(r.divergence).toBeCloseTo(0.1, 4);
    expect(r.evNet).toBeCloseTo(0.66 / (0.57 + 0.05 * 0.57 * 0.43) - 1, 4);
    expect(r.evNetLo).toBeCloseTo(0.63 / (0.57 + 0.05 * 0.57 * 0.43) - 1, 4);
    expect(Object.values(r.grid).every(Boolean)).toBe(true);
  });

  it("odd below 1,60 (e.g. 1,35) is never an entry, whatever the edge", () => {
    const r = v({ probability: 0.9, side: { ask: 0.74, bid: 0.72, askSize: 500 }, other: { ask: 0.28, bid: 0.26 } });
    expect(r.eligible).toBe(false);
    expect(r.reasons).toContain("odd_below_min");
    expect(r.band).toBe("abaixo_1_60");
    expect(financialLabel(r).short).toBe("sem entrada: odd 1,35 < 1,60");
    expect(financialLabel(r).title).toContain("odd 1,35 abaixo de 1,60");
  });

  it("a p11 lean stays a pick but is never an entry; no numeric p = no EV", () => {
    expect(v({ basis: "lean" }).reasons).toEqual(["lean"]);
    const np = v({ probability: null });
    expect(np.reasons).toEqual(["no_probability"]);
    expect([np.evGross, np.evNet, np.evNetLo]).toEqual([null, null, null]);
    expect(v({ basis: "hypothesis" }).reasons).toEqual(["not_qualified"]);
  });

  it("a large model-market gap is treated as an error, not an opportunity", () => {
    const r = v({ probability: 0.78 });                  // 22 pp above the fair 0,56
    expect(r.reasons).toEqual(["divergence"]);
    expect(financialLabel(r).short).toBe("sem entrada: modelo diverge 22 pp");
    expect(financialLabel(r).title).toContain("provável erro, não oportunidade");
    expect(v({ other: null }).reasons).toEqual(["divergence"]);   // no reliable fair price
  });

  it("book quality: spread above 5 c, unknown spread and a stake that does not fit the best ask", () => {
    expect(v({ side: { ask: 0.57, bid: 0.5, askSize: 100 } }).reasons).toContain("spread");
    expect(v({ side: { ask: 0.57, bid: null, askSize: 100 } }).reasons).toContain("spread");
    const thin = v({ side: { ask: 0.57, bid: 0.55, askSize: 10 } });   // US$ 5,70 at the ask
    expect(thin.reasons).toEqual(["thin_book"]);
    expect(thin.grid["b3-d15-l25"]).toBe(false);
  });

  it("identity and time: unverified market or a start 7 h away from the fixture", () => {
    expect(v({ marketVerified: false }).reasons).toEqual(["market_unverified"]);
    expect(v({ marketStart: "2026-11-15T22:00:00Z" }).reasons).toEqual(["start_mismatch"]);
    expect(v({ marketStart: "2026-11-15T20:00:00Z" }).eligible).toBe(true);     // 5 h: R16 tolerance
  });

  it("no edge once the fee and the 3 pp uncertainty are paid", () => {
    const r = v({ probability: 0.6, side: { ask: 0.58, bid: 0.56, askSize: 100 }, other: { ask: 0.44, bid: 0.42 } });
    expect(r.reasons).toEqual(["no_edge"]);
    expect(r.evGross!).toBeGreaterThan(0);                                       // gross looks positive, net with margin is not
    expect(financialLabel(r).title).toContain("o palpite continua");
  });

  it("grid: 8 distinct pre-registered cells including the primary; stricter cells can only drop entries", () => {
    expect(new Set(FIN_GRID.map((c) => c.id)).size).toBe(8);
    expect(FIN_GRID.map((c) => c.id)).toContain(FIN_PRIMARY.id);
    const edge = v({ probability: 0.6, side: { ask: 0.555, bid: 0.535, askSize: 100 }, other: { ask: 0.465, bid: 0.445 } });
    expect(edge.eligible).toBe(true);
    expect(edge.grid["b5-d15-l10"]).toBe(false);                                 // a 5 pp haircut kills this edge
  });

  it("odd bands of the owner's analysis and the frozen-verdict parser", () => {
    expect([1.59, 1.6, 1.8, 2, 2.5, 3.1].map(oddBand)).toEqual(["abaixo_1_60", "1_60_1_80", "1_80_2_00", "2_00_2_50", "acima_2_50", "acima_2_50"]);
    expect(oddBand(null)).toBeNull();
    expect(parseFinVerdict(v({}))?.eligible).toBe(true);
    expect(parseFinVerdict({ version: "fin-v0", eligible: true, reasons: [] })).toBeNull();
    expect(parseFinVerdict(null)).toBeNull();
    expect(financialLabel(v({})).short).toBe("entrada (simulação) @ 1,75 · EV líq. +13,4%");
  });
});

describe("fin-v2 (pre-registered 2026-11-17): fin-v1 plus a cheaper entry", async () => {
  const { financialEligibility: fe, finV2 } = await import("./financial-eligibility");
  const start = "2026-11-20T18:00:00Z";
  const input = (ask: number, bid: number, otherAsk: number, otherBid: number) => ({
    basis: "model", probability: 0.62, side: { ask, bid, askSize: 1000 }, other: { ask: otherAsk, bid: otherBid },
    marketVerified: true, marketStart: start, fixtureStart: start,
  });
  it("a tight book priced at fair passes both versions", () => {
    const v1 = fe(input(0.55, 0.54, 0.46, 0.45));
    expect(v1.eligible).toBe(true);
    expect(finV2(v1)).toMatchObject({ version: "fin-v2", eligible: true, reasons: [] });
  });
  it("a fin-v1 entry with a 3 c spread is not a fin-v2 entry", () => {
    const v1 = fe(input(0.56, 0.53, 0.47, 0.44));
    expect(v1.eligible).toBe(true);
    expect(finV2(v1).reasons).toContain("spread_v2");
    expect(finV2(v1).eligible).toBe(false);
  });
  it("paying more than 1 c over the side's fair price fails fin-v2", () => {
    const v1 = fe(input(0.56, 0.55, 0.46, 0.45));
    expect(finV2(v1).overFair).toBeGreaterThan(0.01);
    expect(finV2(v1).reasons).toContain("over_fair");
  });
  it("never rescues a fin-v1 refusal", () => {
    const v1 = fe({ ...input(0.55, 0.54, 0.46, 0.45), basis: "lean" });
    expect(v1.eligible).toBe(false);
    expect(finV2(v1).eligible).toBe(false);
  });
});
