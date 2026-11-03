import { describe, expect, it } from "vitest";
import { coldStartElo } from "./cold-start";
import { assessPregame } from "./transparent-assessment";
import type { PregameInsight } from "./pregame";

const form = (played: number, wins: number) => ({
  played, wins, losses: played - wins, lastFive: [] as ("W" | "L")[],
  last30Days: { played, wins }, last90Days: { played, wins }, trend: "stable" as const,
});
const insight = (a: number, aw: number, b: number, bw: number): PregameInsight => ({
  type: "insufficient", pickTeamId: null, pickTeamName: null, title: "", reason: "",
  probability1: null, confidenceLabel: "", evidence: [], strengths: [], risks: [],
  form1: form(a, aw), form2: form(b, bw), h2h: { total: 0, team1Wins: 0, team2Wins: 0 },
  rank1: null, rank2: null, rankingDate: null, rankingSource: null,
});

describe("cold-start Elo (<50 series)", () => {
  it("no sample: no lean and no number", () => {
    const r = coldStartElo({ probability1: 0.8, games1: 0, games2: 7, historicalSamples: 900 });
    expect(r).toMatchObject({ tier: "none", lean: null, probability1: null });
  });
  it("small sample: shrinks towards 50% and never exposes a percentage", () => {
    const r = coldStartElo({ probability1: 0.7, games1: 2, games2: 4, historicalSamples: 30 });
    expect(r.tier).toBe("preliminary");
    expect(r.probability1).toBeNull();
    expect(r.weight).toBeCloseTo(2 / 12, 6);
    expect(r.shrunk1).toBeCloseTo(0.5 + (2 / 12) * 0.2, 6);
    expect(r.lean).toBe("team1");
  });
  it("small sample with tiny raw edge abstains", () => {
    const r = coldStartElo({ probability1: 0.55, games1: 1, games2: 1, historicalSamples: 10 });
    expect(r.lean).toBeNull();
  });
  it("full threshold keeps the normal Elo probability", () => {
    const r = coldStartElo({ probability1: 0.62, games1: 5, games2: 9, historicalSamples: 50 });
    expect(r).toMatchObject({ tier: "calibrated", probability1: 0.62, lean: "team1" });
  });
  it("49 series overall is still preliminary", () => {
    expect(coldStartElo({ probability1: 0.62, games1: 9, games2: 9, historicalSamples: 49 }).tier)
      .toBe("preliminary");
  });
});

describe("cold-start form assessment (1–2 series)", () => {
  it("2-0 vs 0-2 gives a preliminary lean without a percentage", () => {
    const r = assessPregame(insight(2, 2, 2, 0), "A", "B");
    expect(r.kind).toBe("preliminary");
    expect(r.botViews[0]?.side).toBe("team1");
    expect(r.probability1).toBe(0.5);
    expect(r.confidence).toBe("baixa");
  });
  it("1-0 vs 0-1 gives only a minimal lean (preliminary, 1 bar, no %)", () => {
    const r = assessPregame(insight(1, 1, 1, 0), "A", "B");
    expect(r.kind).toBe("preliminary");
    expect(r.botViews[0]?.side).toBe("team1");
    expect(r.evidenceGrade?.level).toBe(1);
  });
  it("one team without any series: lean from the real results only, 1 bar", () => {
    const r = assessPregame(insight(4, 4, 0, 0), "A", "B");
    expect(r.kind).toBe("preliminary");
    expect(r.botViews[0]?.side).toBe("team1");
    expect(r.evidenceGrade?.level).toBe(1);
  });
  it("3+ series each still uses the exploratory form index", () => {
    expect(assessPregame(insight(3, 3, 3, 0), "A", "B").kind).toBe("exploratory_form");
  });
});
