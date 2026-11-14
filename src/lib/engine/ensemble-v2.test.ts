import { describe, expect, it } from "vitest";
import { buildSeriesLabForecasts, SHADOW_ENSEMBLE_V2 } from "./series-lab";
import { SHADOW_CHALLENGERS, SHADOW_ENSEMBLE_V2_VERSION } from "./shadow-forecast";

const iso = (h: number) => new Date(Date.parse("2026-10-01T00:00:00Z") + h * 3600_000).toISOString();
const fmtScore = (f: string, aWon: boolean) => { const w = f === "BO1" ? 1 : f === "BO5" ? 3 : 2; return aWon ? [w, 0] : [0, w]; };
/** Slot-1 heavy history: team1 wins most series, which is what made v1's intercept/neutral terms biased. */
function history(n: number, seed = 1) {
  let s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: n }, (_, i) => {
    const f = ["BO1", "BO3", "BO5"][i % 3]!, a = "t" + Math.floor(rnd() * 12), b0 = "t" + Math.floor(rnd() * 12), b = b0 === a ? a + "x" : b0;
    const [s1, s2] = fmtScore(f, rnd() < 0.72);
    return { id: "h" + i, scheduled_at: iso(i * 6), format: f, team1_id: a, team2_id: b, team1_score: s1, team2_score: s2, tournament: { tier: i % 4 ? "c" : "s" } };
  });
}
const both = (hist: any[], a: string, b: string, f: string, tier = "c") => {
  const cutoff = Date.parse(iso(hist.length * 6 + 24));
  const t = (x: string, y: string) => ({ id: x + y, scheduled_at: iso(hist.length * 6 + 30), format: f, team1_id: x, team2_id: y, tournament: { tier } });
  const [ab, ba] = buildSeriesLabForecasts(hist, [t(a, b), t(b, a)], cutoff);
  return { ab: ab!, ba: ba! };
};

describe("ensemble-v2 is symmetric on the FINAL forecast (audit A3)", () => {
  it("is registered as a new shadow; v1 is kept", () => {
    expect(SHADOW_ENSEMBLE_V2).toBe(SHADOW_ENSEMBLE_V2_VERSION);
    expect(SHADOW_CHALLENGERS).toEqual(expect.arrayContaining(["ensemble-v1/elo-glicko-ctx", SHADOW_ENSEMBLE_V2]));
  });
  for (const f of ["BO1", "BO3", "BO5"]) for (const tier of ["s", "c"]) {
    it(`P(A,B) + P(B,A) = 1 for ${f}, tier ${tier}`, () => {
      const { ab, ba } = both(history(300), "t1", "t2", f, tier);
      expect(ab.ensembleV2 + ba.ensembleV2).toBeCloseTo(1, 5);
    });
  }
  it("renaming the team ids does not change the forecast", () => {
    const h = history(300);
    const ren = (id: string | null) => (id ? id.replace(/^t/, "team_") : id);
    const h2 = h.map((m) => ({ ...m, team1_id: ren(m.team1_id), team2_id: ren(m.team2_id) }));
    expect(both(h, "t1", "t2", "BO3").ab.ensembleV2).toBeCloseTo(both(h2, "team_1", "team_2", "BO3").ab.ensembleV2, 6);
  });
  it("small samples: unknown teams and a 5-series history stay complementary (unknown = 50%)", () => {
    const small = history(5);
    const u = both(small, "zz1", "zz2", "BO1");
    expect(u.ab.ensembleV2).toBeCloseTo(0.5, 6);
    const k = both(small, "t1", "t2", "BO3");
    expect(k.ab.ensembleV2 + k.ba.ensembleV2).toBeCloseTo(1, 5);
  });
  // Re-audit F03 (2026-11-14): the remaining checks the re-audit asked for.
  it("the input order of the history never changes the forecast", () => {
    const h = history(300, 7);
    const shuffled = [...h].sort((x, y) => (x.id.length * 7919 + x.id.charCodeAt(x.id.length - 1)) % 13 - (y.id.length * 7919 + y.id.charCodeAt(y.id.length - 1)) % 13 || y.id.localeCompare(x.id));
    expect(shuffled.map((m) => m.id)).not.toEqual(h.map((m) => m.id));
    for (const f of ["BO1", "BO3", "BO5"]) expect(both(shuffled, "t1", "t2", f).ab.ensembleV2).toBeCloseTo(both(h, "t1", "t2", f).ab.ensembleV2, 9);
  });
  it("an extreme gap stays finite, below certainty and complementary (symmetric clipping)", () => {
    const lop = Array.from({ length: 90 }, (_, i) => ({ id: "x" + i, scheduled_at: iso(i * 6), format: "BO3", team1_id: i % 2 ? "A" : "B",
      team2_id: i % 2 ? "B" : "A", team1_score: i % 2 ? 2 : 0, team2_score: i % 2 ? 0 : 2, tournament: { tier: "s" } }));
    const { ab, ba } = both(lop, "A", "B", "BO3", "s");
    expect(Number.isFinite(ab.ensembleV2)).toBe(true);
    expect(ab.ensembleV2).toBeGreaterThan(0.5);
    expect(ab.ensembleV2).toBeLessThan(1);
    expect(ab.ensembleV2 + ba.ensembleV2).toBeCloseTo(1, 6);
  });
  it("calibration follows strength: a stronger opponent never gets a higher chance", () => {
    // ladder: t9 > t5 > t0 (each team beats lower-ranked ones ~80% of the time)
    let s = 3; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const ladder = Array.from({ length: 600 }, (_, i) => {
      const a = Math.floor(rnd() * 10), b0 = Math.floor(rnd() * 10), b = b0 === a ? (a + 1) % 10 : b0;
      const aWins = rnd() < (a > b ? 0.8 : 0.2);
      return { id: "l" + i, scheduled_at: iso(i * 6), format: "BO3", team1_id: "t" + a, team2_id: "t" + b,
        team1_score: aWins ? 2 : 0, team2_score: aWins ? 0 : 2, tournament: { tier: "c" } };
    });
    const vsWeak = (x: string) => both(ladder, x, "t0", "BO3").ab.ensembleV2;
    expect(vsWeak("t9")).toBeGreaterThan(vsWeak("t5"));
    expect(vsWeak("t5")).toBeGreaterThan(0.5);
  });
  it("documents the v1 defect it replaces: v1 is not complementary on a slot-1 heavy history", () => {
    const { ab, ba } = both(history(300), "zz1", "zz2", "BO3", "s");
    expect(Math.abs(ab.ensemble + ba.ensemble - 1)).toBeGreaterThan(0.05);
  });
});
