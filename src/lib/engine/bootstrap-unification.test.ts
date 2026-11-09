import { describe, expect, it } from "vitest";
import { pairedBootstrap as sharedBootstrap } from "./paired-bootstrap";
import { pairedBootstrap as marketBootstrap } from "./market-correction";

/** Frozen copies of the two implementations as they were before the unification
 * (2026-11-09). Both public functions must keep returning exactly these numbers. */
function legacyShared(diffs: readonly number[], opts: { B?: number; seed?: number; level?: number; clusters?: readonly (string | number)[]; minClusters?: number } = {}) {
  const B = opts.B ?? 2000, level = opts.level ?? 0.95;
  const xs = diffs.filter(Number.isFinite);
  if (xs.length !== diffs.length) return null;
  const n = xs.length;
  if (n < 2) return null;
  const keys = opts.clusters && opts.clusters.length === n ? opts.clusters : null;
  let groups: number[][] = [];
  if (keys) {
    const at = new Map<string | number, number>();
    keys.forEach((k, i) => { let g = at.get(k); if (g === undefined) { g = groups.length; at.set(k, g); groups.push([]); } groups[g]!.push(i); });
  }
  const clustered = groups.length >= (opts.minClusters ?? 10);
  if (!clustered) groups = xs.map((_, i) => [i]);
  let s = (opts.seed ?? 20261109) >>> 0;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const means: number[] = [];
  for (let b = 0; b < B; b++) {
    let t = 0, c = 0;
    for (let g = 0; g < groups.length; g++) for (const i of groups[Math.floor(rnd() * groups.length)]!) { t += xs[i]!; c++; }
    means.push(t / c);
  }
  means.sort((a, b) => a - b);
  const a = (1 - level) / 2;
  const q = (f: number) => means[Math.min(B - 1, Math.max(0, Math.floor(f * (B - 1))))]!;
  return { n, mean: xs.reduce((u, v) => u + v, 0) / n, lower: q(a), upper: q(1 - a), level, clustered };
}
function legacyMarket(diffs: readonly number[], B = 10_000, seed = 20261109) {
  const n = diffs.length;
  if (n === 0) return null;
  const mean = diffs.reduce((a, b) => a + b, 0) / n;
  if (n < 2) return { mean, lower: mean, upper: mean };
  let s = seed >>> 0;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const means = new Float64Array(B);
  for (let b = 0; b < B; b++) {
    let t = 0;
    for (let i = 0; i < n; i++) t += diffs[Math.floor(rnd() * n)]!;
    means[b] = t / n;
  }
  means.sort();
  return { mean, lower: means[Math.floor(0.025 * B)]!, upper: means[Math.min(B - 1, Math.floor(0.975 * B))]! };
}

function sample(seed: number, n: number): number[] {
  let s = seed >>> 0;
  const out: number[] = [];
  for (let i = 0; i < n; i++) { s = (Math.imul(s, 22695477) + 1) >>> 0; out.push((s / 4294967296 - 0.45) * (i % 3 ? 0.3 : 1.2)); }
  return out;
}

describe("one bootstrap implementation, identical numbers", () => {
  const inputs = [[], [0.1], [0, 0, 0], [0.2, -0.1], sample(1, 7), sample(2, 43), sample(3, 150), sample(4, 400)];
  it("shared pairedBootstrap is unchanged (B, seed, level, clusters)", () => {
    for (const xs of inputs) {
      const days = xs.map((_, i) => "d" + (i % 13));
      for (const o of [{}, { B: 4000 }, { B: 1000, seed: 7, level: 1 - 0.05 / 7 }, { clusters: days }, { clusters: days, minClusters: 20 }, { B: 4000, clusters: xs.map((_, i) => i % 4) }]) {
        expect(sharedBootstrap(xs, o)).toStrictEqual(legacyShared(xs, o));
      }
    }
    expect(sharedBootstrap([0.1, Number.NaN])).toBeNull();
  });
  it("market-correction pairedBootstrap is unchanged (its own quantile rule and n = 1)", () => {
    for (const xs of inputs) {
      expect(marketBootstrap(xs)).toStrictEqual(legacyMarket(xs));
      expect(marketBootstrap(xs, 2000, 1)).toStrictEqual(legacyMarket(xs, 2000, 1));
      expect(marketBootstrap(xs, 777, 99)).toStrictEqual(legacyMarket(xs, 777, 99));
    }
  });
});
