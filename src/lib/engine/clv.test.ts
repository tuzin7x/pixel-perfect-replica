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
