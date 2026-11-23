import { describe, expect, it } from "vitest";
import { humanMs, pct, percentile } from "./latency";

describe("latency", () => {
  it("nearest-rank percentiles ignoring negative and invalid values", () => {
    expect(percentile([5, 1, 3, 2, 4], 0.5)).toBe(3);
    expect(percentile([1, 2, 3, 4, 100], 0.95)).toBe(100);
    expect(pct([-1, NaN, 10]).n).toBe(1);
    expect(pct([]).p50).toBeNull();
  });
  it("formats durations", () => {
    expect(humanMs(4_000)).toBe("4 s");
    expect(humanMs(9 * 60_000)).toBe("9 min");
    expect(humanMs(65 * 60_000)).toBe("1 h 5 min");
    expect(humanMs(null)).toBe("—");
  });
});
