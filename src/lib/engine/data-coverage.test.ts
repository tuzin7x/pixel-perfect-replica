/** Re-audit item 19 (2026-11-14): coverage of the free data per period/tier, missingness and drift. */
import { describe, expect, it } from "vitest";
import { COVERAGE_FACTORS, coverageDrift, coverageTable, tierLabel } from "./data-coverage";

const now = Date.parse("2026-11-14T12:00:00Z");
const ago = (d: number) => new Date(now - d * 86400_000).toISOString();
const row = (d: number, tier: string | null, avail: string[], partial: string[] = []) => ({
  scheduled_at: ago(d), tier,
  factors: COVERAGE_FACTORS.filter((f) => avail.includes(f) || partial.includes(f)).map((id) => ({ id, status: avail.includes(id) ? "available" : "partial" })),
});

describe("coverage table (re-audit item 19)", () => {
  it("shares per period and tier, missing factors counted as missing, a 'todos' row per period", () => {
    const t = coverageTable([row(1, "s", ["maps", "roster"]), row(2, "S", ["maps"], ["roster"]), row(3, "x", [])], { now, periodDays: 7, periods: 2 });
    const s = t.find((c) => c.tier === "S")!;
    expect(s.n).toBe(2);
    expect(s.share["maps"]).toEqual({ available: 1, partial: 0, missing: 0 });
    expect(s.share["roster"]).toEqual({ available: 0.5, partial: 0.5, missing: 0 });
    expect(s.share["players"]!.missing).toBe(1);
    expect(t.find((c) => c.tier === "todos")!.n).toBe(3);
    expect(t.find((c) => c.tier === "outros")!.n).toBe(1);
    expect(tierLabel(null)).toBe("outros");
  });
  it("buckets count back from now; future fixtures and those older than the window are left out", () => {
    const t = coverageTable([row(1, "a", []), row(8, "a", []), row(30, "a", []), { ...row(0, "a", []), scheduled_at: new Date(now + 3600_000).toISOString() }], { now, periodDays: 7, periods: 2 });
    expect(t.filter((c) => c.tier === "A").map((c) => [c.period, c.n])).toEqual([["2026-11-07", 1], ["2026-10-31", 1]]);
  });
});

describe("coverage drift", () => {
  it("flags a factor whose availability fell by >= 20 points in the latest period, with enough fixtures", () => {
    const old = Array.from({ length: 30 }, (_, i) => row(8 + (i % 6), "s", ["maps", "roster"]));
    const fresh = Array.from({ length: 25 }, (_, i) => row(1 + (i % 6), "s", i < 5 ? ["maps", "roster"] : ["roster"]));
    const d = coverageDrift(coverageTable([...old, ...fresh], { now, periodDays: 7, periods: 2 }));
    const maps = d.find((x) => x.tier === "S" && x.factor === "maps")!;
    expect(maps).toMatchObject({ nBefore: 30, nAfter: 25 });
    expect(maps.before).toBeCloseTo(1, 9);
    expect(maps.after).toBeCloseTo(0.2, 9);
    expect(d.some((x) => x.factor === "roster")).toBe(false);
  });
  it("never flags on small samples", () => {
    const d = coverageDrift(coverageTable([row(1, "b", []), row(9, "b", ["maps"])], { now, periodDays: 7, periods: 2 }));
    expect(d).toEqual([]);
  });
});
