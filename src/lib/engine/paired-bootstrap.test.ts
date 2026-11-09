import { describe, expect, it } from "vitest";
import { pairedBootstrap } from "./paired-bootstrap";

describe("pairedBootstrap", () => {
  const xs = Array.from({ length: 60 }, (_, i) => (i % 4 === 0 ? 0.5 : -0.1));
  it("is deterministic and brackets the mean", () => {
    const a = pairedBootstrap(xs)!, b = pairedBootstrap(xs)!;
    expect(a).toEqual(b);
    expect(a.lower).toBeLessThan(a.mean);
    expect(a.upper).toBeGreaterThan(a.mean);
    expect(a.clustered).toBe(false);
  });
  it("clusters only with enough distinct clusters", () => {
    expect(pairedBootstrap(xs, { clusters: xs.map((_, i) => "d" + (i % 4)) })!.clustered).toBe(false);
    expect(pairedBootstrap(xs, { clusters: xs.map((_, i) => "d" + (i % 12)) })!.clustered).toBe(true);
  });
  it("widens with the Bonferroni level", () => {
    const a = pairedBootstrap(xs, { B: 4000 })!, b = pairedBootstrap(xs, { B: 4000, level: 1 - 0.05 / 7 })!;
    expect(b.lower).toBeLessThanOrEqual(a.lower);
    expect(b.upper).toBeGreaterThanOrEqual(a.upper);
  });
  it("needs two finite items", () => {
    expect(pairedBootstrap([0.1])).toBeNull();
    expect(pairedBootstrap([0.1, Number.NaN])).toBeNull();
  });
});
