import { describe, expect, it } from "vitest";
import { walkV6, V6_SHADOW_PARAMS } from "./v6-lab";
import { buildV6ShadowForecasts, SHADOW_V6, SHADOW_V6_Q2, SHADOW_V6_Q3, SHADOW_CHALLENGERS } from "./shadow-forecast";

const H = 3600_000, t0 = Date.parse("2026-11-01T00:00:00Z");
const ms: any[] = [
  { id: "a", at: t0, a: "A", b: "B", sa: 3, sb: 0, format: "BO5", tier: null },
  { id: "b", at: t0 + H, a: "A", b: "B", sa: 0, sb: 1, format: "BO1", tier: null },
  { id: "t", at: t0 + 30 * H, a: "A", b: "B", sa: 0, sb: 0, format: "BO3", tier: null },
];
const run = (queueFix: boolean) => walkV6(ms, V6_SHADOW_PARAMS, { asOf: t0 + 20 * H, forecastOnly: new Set(["t"]), queueFix }).at(-1)!.p;

describe("V6 result queue (audit A7)", () => {
  it("repro: BO5 A3-0B then BO1 A0-1B one hour later -> 83.7837% before, 64.7627% with each result once by availability", () => {
    expect(run(false)).toBeCloseTo(0.837837, 6);
    expect(run(true)).toBeCloseTo(0.647627, 6);
  });
  it("the corrected walk applies each result exactly once (n counts)", () => {
    const r = walkV6(ms, V6_SHADOW_PARAMS, { asOf: t0 + 20 * H, forecastOnly: new Set(["t"]), queueFix: true }).at(-1)!;
    expect([r.nA, r.nB]).toEqual([2, 2]);
    const old = walkV6(ms, V6_SHADOW_PARAMS, { asOf: t0 + 20 * H, forecastOnly: new Set(["t"]) }).at(-1)!;
    expect([old.nA, old.nB]).toEqual([2, 2]); // old walk: BO5 applied twice, BO1 never
  });
  // Re-audit F06 (2026-11-14): ties, forecast-only targets and repeated walks.
  it("ties: two results available at the same instant are each applied once, in a fixed order", () => {
    const tie: any[] = [
      { id: "a", at: t0, a: "A", b: "B", sa: 2, sb: 0, format: "BO3", tier: null },
      { id: "b", at: t0, a: "A", b: "C", sa: 0, sb: 2, format: "BO3", tier: null },
      { id: "t", at: t0 + 30 * H, a: "A", b: "B", sa: 0, sb: 0, format: "BO3", tier: null },
    ];
    const walk = () => walkV6(tie, V6_SHADOW_PARAMS, { asOf: t0 + 20 * H, forecastOnly: new Set(["t"]), queueFix: true }).at(-1)!;
    const r = walk();
    expect(r.nA).toBe(2);
    expect(r.nB).toBe(1);
    expect(walk().p).toBe(r.p); // deterministic
  });
  it("a forecast-only target never moves a rating, and the same target forecast twice gives the same p", () => {
    const base = walkV6(ms, V6_SHADOW_PARAMS, { asOf: t0 + 20 * H, forecastOnly: new Set(["t"]), queueFix: true }).at(-1)!.p;
    const withScore: any[] = [...ms.slice(0, 2), { ...ms[2], sa: 2, sb: 0 }, { ...ms[2], id: "t2" }];
    const rows = walkV6(withScore, V6_SHADOW_PARAMS, { asOf: t0 + 20 * H, forecastOnly: new Set(["t", "t2"]), queueFix: true });
    expect(rows.at(-2)!.p).toBe(base);
    expect(rows.at(-1)!.p).toBe(base);
    expect([rows.at(-1)!.nA, rows.at(-1)!.nB]).toEqual([2, 2]);
  });
  it("is recorded as a new shadow next to the unchanged V6", () => {
    expect(SHADOW_CHALLENGERS).toEqual(expect.arrayContaining([SHADOW_V6, SHADOW_V6_Q2]));
    const now = t0 + 25 * H;
    const hist = [
      { id: "a", scheduled_at: new Date(t0).toISOString(), status: "finished", format: "BO5", team1_id: "A", team2_id: "B", team1_score: 3, team2_score: 0 },
      { id: "b", scheduled_at: new Date(t0 + H).toISOString(), status: "finished", format: "BO1", team1_id: "A", team2_id: "B", team1_score: 0, team2_score: 1 },
    ];
    const tgt = [{ id: "t", status: "upcoming", scheduled_at: new Date(t0 + 28 * H).toISOString(), format: "BO3", team1_id: "A", team2_id: "B" }];
    const d = buildV6ShadowForecasts(hist as any, tgt as any, now);
    expect(d.map((x) => x.model_version).sort()).toEqual([SHADOW_V6, SHADOW_V6_Q3].sort());
    const v = Object.fromEntries(d.map((x) => [x.model_version, x.team1_prob]));
    expect(v[SHADOW_V6]).not.toBe(v[SHADOW_V6_Q3]);
  });
});

describe("V6 prior from the first event in time (performance mission, 2026-11-14)", () => {
  // X's first event is a BO5 at t0 (tier 3, ready after 8 h); its next a BO1 at t0+1h (tier 0, ready after 2 h).
  const ev: any[] = [
    { id: "x1", at: t0, a: "X", b: "Y", sa: 3, sb: 2, format: "BO5", tier: 3 },
    { id: "x2", at: t0 + H, a: "X", b: "Z", sa: 1, sb: 0, format: "BO1", tier: 0 },
    { id: "tx", at: t0 + 30 * H, a: "X", b: "W", sa: 0, sb: 0, format: "BO3", tier: 1 },
  ];
  const last = (o: object) => walkV6(ev, V6_SHADOW_PARAMS, { asOf: t0 + 20 * H, forecastOnly: new Set(["tx"]), ...o }).at(-1)!;
  const tierPrior = (tier: number) => 1500 + V6_SHADOW_PARAMS.tierStep * tier;
  it("repro: the queue walk took X's prior from the BO1 applied first; the fix and the original walk use the BO5", () => {
    expect(last({ queueFix: true }).priorA).toBe(tierPrior(0));            // defect: later event's tier
    expect(last({ queueFix: true, priorFix: true }).priorA).toBe(tierPrior(3));
    expect(last({}).priorA).toBe(tierPrior(3));                              // the pre-registered walk always did
  });
  it("the fix changes nothing when the first applied result is also the first event", () => {
    const run = (o: object) => walkV6(ms, V6_SHADOW_PARAMS, { asOf: t0 + 20 * H, forecastOnly: new Set(["t"]), queueFix: true, ...o }).at(-1)!;
    expect(run({ priorFix: true })).toEqual(run({}));
  });
  it("the shadow records V6q3 (fixed) and no longer V6q2; both stay in the challenger list for their scoreboards", async () => {
    expect(SHADOW_CHALLENGERS).toContain(SHADOW_V6_Q2);
    expect(SHADOW_CHALLENGERS).toContain(SHADOW_V6_Q3);
    const src = (await import("node:fs")).readFileSync("src/lib/engine/shadow-forecast.ts", "utf8");
    expect(src).toMatch(/\[\[SHADOW_V6, rows\], \[SHADOW_V6_Q3, rowsQ3\]\]/);
    expect(src).not.toMatch(/\[SHADOW_V6_Q2, rowsQ2\]/);
  });
});
