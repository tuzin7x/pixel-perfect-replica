import { describe, expect, it } from "vitest";
import { walletPulseBuckets } from "./wallet-pulse-chart";

const end = Date.parse("2026-11-22T18:30:00Z");
const stamp = (ms: number) => new Date(ms).toISOString();
const trade = (id: string, ms: number, value: unknown) => ({
  id, timestamp: stamp(ms), value_usd: value as number,
});

describe("observed volume pulse", () => {
  it("builds 12 two-hour windows and counts stored fills without inferring market volume", () => {
    const records = [
      trade("first", end - 22 * 60 * 60_000, 1000),
      trade("second", end - 60_000, 500),
    ];
    const rows = walletPulseBuckets(records, end);
    expect(rows).toHaveLength(12);
    expect(rows.reduce((sum, p) => sum + p.trades, 0)).toBe(2);
    expect(rows.reduce((sum, p) => sum + p.volume, 0)).toBe(1500);
    expect(rows.every((p, i) => i === 0 || p.at - rows[i - 1]!.at === 2 * 60 * 60_000)).toBe(true);
  });
  it("includes the exact last 24 hours instead of rounding the observation window forward", () => {
    const rows = walletPulseBuckets([
      trade("edge-old", end - 24 * 60 * 60_000, 100),
      trade("edge-current", end, 200),
      trade("too-old", end - 24 * 60 * 60_000 - 1, 900),
    ], end);
    expect(rows.reduce((sum, point) => sum + point.volume, 0)).toBe(300);
    expect(rows.reduce((sum, point) => sum + point.trades, 0)).toBe(2);
    expect(rows[0]?.at).toBe(end - 24 * 60 * 60_000);
  });
  it("rejects future, invalid, negative, zero and old observations", () => {
    const rows = walletPulseBuckets([
      trade("valid", end - 1000, 100),
      trade("future", end + 1000, 5000),
      trade("old", end - 30 * 60 * 60_000, 5000),
      trade("negative", end - 2000, -1),
      trade("zero", end - 3000, 0),
      trade("invalid", end - 4000, "n/a"),
    ], end);
    expect(rows.reduce((sum, p) => sum + p.volume, 0)).toBe(100);
    expect(rows.reduce((sum, p) => sum + p.trades, 0)).toBe(1);
  });
  it("does not construct a chart without a valid observation cutoff", () => {
    expect(walletPulseBuckets([], 0)).toEqual([]);
    expect(walletPulseBuckets([], NaN)).toEqual([]);
    expect(walletPulseBuckets([], Infinity)).toEqual([]);
  });
});