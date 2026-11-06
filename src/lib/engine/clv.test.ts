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

import { pickClvFromTicks } from "./clv";
describe("pick CLV from ticks", () => {
  it("is positive when the market moved toward the pick before kickoff", () => {
    const t = [{ at: 0, ask: 0.5 }, { at: 3600_000, ask: 0.55 }, { at: 7200_000, ask: 0.6 }];
    expect(pickClvFromTicks(t, 1000, 8000_000)).toBeCloseTo(0.6 / 0.55 - 1);
  });
  it("needs at least two pre-kickoff ticks apart", () => {
    expect(pickClvFromTicks([{ at: 0, ask: 0.5 }], 0, 10)).toBeNull();
  });
});
