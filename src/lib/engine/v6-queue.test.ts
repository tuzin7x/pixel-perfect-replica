import { describe, expect, it } from "vitest";
import { walkV6, V6_SHADOW_PARAMS } from "./v6-lab";
import { buildV6ShadowForecasts, SHADOW_V6, SHADOW_V6_Q2, SHADOW_CHALLENGERS } from "./shadow-forecast";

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
    expect(d.map((x) => x.model_version).sort()).toEqual([SHADOW_V6, SHADOW_V6_Q2].sort());
    const v = Object.fromEntries(d.map((x) => [x.model_version, x.team1_prob]));
    expect(v[SHADOW_V6]).not.toBe(v[SHADOW_V6_Q2]);
  });
});
