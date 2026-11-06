import { describe, expect, it } from "vitest";
import { clv, summarizeClv } from "./clv";

describe("closing-line value", () => {
  it("is positive when the recorded odd beat the closing price", () => {
    expect(clv(2.0, 0.55)).toBeCloseTo(0.1);
    expect(clv(1.8, 0.5)).toBeCloseTo(-0.1);
  });
  it("rejects invalid inputs", () => {
    expect(clv(1, 0.5)).toBeNull();
    expect(clv(2, 1)).toBeNull();
  });
  it("summarizes average and share that beat the close", () => {
    const s = summarizeClv([0.1, -0.05, null, 0.02]);
    expect(s.n).toBe(3);
    expect(s.beat).toBe(2);
    expect(s.avg).toBeCloseTo(0.0233, 3);
  });
});

import { pickClvFromTicks, fairPrice } from "./clv";
describe("pick CLV from ticks", () => {
  const t = (at: number, bid: number, ask: number) => ({ at, bid, ask });
  it("is positive when the fair price moved toward the pick before kickoff", () => {
    const v = pickClvFromTicks([t(0, 0.49, 0.51), t(3600_000, 0.54, 0.56), t(7200_000, 0.59, 0.61)], 1000, 8000_000);
    expect(v).toBeCloseTo(0.6 / 0.55 - 1);
  });
  it("ignores empty books (ask 0,95 / bid 0,05)", () => {
    expect(fairPrice(t(0, 0.05, 0.95))).toBeNull();
    const v = pickClvFromTicks([t(0, 0.05, 0.95), t(3600_000, 0.6, 0.62), t(7200_000, 0.63, 0.65)], 0, 8000_000);
    expect(v).toBeCloseTo(0.64 / 0.61 - 1);
  });
  it("needs two real prices apart", () => {
    expect(pickClvFromTicks([t(0, 0.49, 0.51)], 0, 10)).toBeNull();
  });
});
