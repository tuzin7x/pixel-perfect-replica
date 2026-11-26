import { describe, expect, it } from "vitest";
import { candlesFrom, moneyHeat } from "./market-candles";

const T0 = Date.UTC(2026, 10, 26, 12, 0);
describe("market candles and money heat (owner 2026-11-26)", () => {
  it("builds OHLC candles, each opening at the previous close", () => {
    const fills = [{ ts: T0, price: 0.5, usd: 100 }, { ts: T0 + 60_000, price: 0.55, usd: 50 }, { ts: T0 + 6 * 60_000, price: 0.45, usd: 20 }];
    const { bucketMin, candles } = candlesFrom(fills);
    expect(bucketMin).toBe(5);
    expect(candles).toHaveLength(2);
    expect(candles[0]).toMatchObject({ o: 0.5, h: 0.55, l: 0.5, c: 0.55, usd: 150 });
    expect(candles[1]).toMatchObject({ o: 0.55, c: 0.45, l: 0.45, usd: 20 });
    expect(candlesFrom([]).candles).toEqual([]);
  });
  it("caps the candle count with a wider bucket", () => {
    const fills = Array.from({ length: 300 }, (_, i) => ({ ts: T0 + i * 10 * 60_000, price: 0.4 + (i % 10) / 100, usd: 10 }));
    const { bucketMin, candles } = candlesFrom(fills, 48);
    expect(bucketMin).toBe(120);
    expect(candles.length).toBeLessThanOrEqual(48);
  });
  it("puts money in the right local day and hour", () => {
    const h = moneyHeat([{ ts: T0, price: 0.5, usd: 300 }], T0 + 3_600_000, -180, 6);
    expect(h.cells[5]![9]).toBe(300); // 12:00 UTC = 09h in Brasília, today = last row
    expect(h.max).toBe(300);
    expect(h.days).toHaveLength(6);
  });
});
