import { describe, expect, it } from "vitest";
import { LEAN_TIERS, formLeanP1, leanPick, leanTierEligible, leanWaits } from "./lean-pick";

const base = { eloP1: null, ensembleP1: null, mlP1: null, formP1: null, sampleOk: true };

describe("policy p11 lean pick (owner, 2026-11-14)", () => {
  it("only the Painel tiers S, 1, 2 and 3 (PandaScore s, a, b, c) are covered; tier D and unknown are not", () => {
    for (const t of ["s", "a", "b", "c", "S", " c "]) expect(leanTierEligible(t)).toBe(true);
    for (const t of ["d", "", null, undefined, 3, "tier1"]) expect(leanTierEligible(t)).toBe(false);
    expect([...LEAN_TIERS].sort()).toEqual(["a", "b", "c", "s"]);
  });

  it("the side follows the models in a fixed order: Elo, then ensemble, then ML, then form", () => {
    expect(leanPick({ ...base, eloP1: 0.541, ensembleP1: 0.42, mlP1: 0.3 })).toMatchObject({ side: "team1", source: "elo", p1: 0.541, showPercent: true });
    expect(leanPick({ ...base, eloP1: 0.459 })).toMatchObject({ side: "team2", source: "elo", p1: 0.459 });
    expect(leanPick({ ...base, ensembleP1: 0.575, mlP1: 0.2 })).toMatchObject({ side: "team1", source: "ensemble" });
    expect(leanPick({ ...base, mlP1: 0.48 })).toMatchObject({ side: "team2", source: "ml" });
    expect(leanPick({ ...base, formP1: 0.53 })).toMatchObject({ side: "team1", source: "form", p1: null, formP1: 0.53, showPercent: false });
  });

  it("an exact 50% is no lean and passes to the next source; nothing at all = no lean", () => {
    expect(leanPick({ ...base, eloP1: 0.5, ensembleP1: 0.51 })).toMatchObject({ source: "ensemble", side: "team1" });
    expect(leanPick({ ...base, eloP1: 0.5, formP1: 0.5 })).toBeNull();
    expect(leanPick(base)).toBeNull();
    expect(leanPick({ ...base, eloP1: Number.NaN, ensembleP1: 1, mlP1: 0 })).toBeNull();     // invalid probabilities
  });

  it("R15: a model lean below the sample gate is recorded without a %", () => {
    expect(leanPick({ ...base, eloP1: 0.55, sampleOk: false })).toMatchObject({ source: "elo", showPercent: false, p1: 0.55 });
  });

  it("like a p10 abstention, a lean waits until T-1h while any model input is missing, then records", () => {
    const now = Date.parse("2026-11-15T05:00:00Z"), H = 3600_000;
    const ens = leanPick({ ...base, ensembleP1: 0.6 })!, elo = leanPick({ ...base, eloP1: 0.6 })!;
    const in2h = new Date(now + 2 * H).toISOString(), in1h = new Date(now + H).toISOString();
    expect(leanWaits(ens, ["elo"], in2h, now, H)).toBe(true);
    expect(leanWaits(elo, ["ml"], in2h, now, H)).toBe(true);           // the ML may still give a >= 60% pick
    expect(leanWaits(ens, ["elo"], in1h, now, H)).toBe(false);         // T-1h: record with what exists
    expect(leanWaits(elo, [], in2h, now, H)).toBe(false);              // every input present: decided now
  });

  it("form index: same smoothing as the assessment, 0.5 without a gap, clamped to 0.44..0.56", () => {
    expect(formLeanP1({ wins: 7, played: 10 }, { wins: 3, played: 10 })).toBeCloseTo(0.5 + (11 / 18 - 7 / 18) * 0.23, 3);
    expect(formLeanP1({ wins: 5, played: 10 }, { wins: 5, played: 10 })).toBe(0.5);
    expect(formLeanP1({ wins: 0, played: 0 }, { wins: 0, played: 0 })).toBe(0.5);
    expect(formLeanP1({ wins: 30, played: 30 }, { wins: 0, played: 30 })).toBe(0.56);
    expect(formLeanP1(null, { wins: 3, played: 3 })).toBeLessThan(0.5);
  });
});
