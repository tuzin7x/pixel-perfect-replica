import { describe, it, expect } from "vitest";
import { consensusElite, consensusSide, v6ConsensusProbabilities, CONSENSUS_EMBARGO_MS } from "./consensus";
import { assessPregame } from "./transparent-assessment";
import type { PregameInsight } from "./pregame";

describe("consensusSide", () => {
  it("needs both models on the same side above their thresholds", () => {
    expect(consensusSide(0.6, 0.65)).toBe("team1");
    expect(consensusSide(0.4, 0.35)).toBe("team2");
    expect(consensusSide(0.599, 0.9)).toBeNull();
    expect(consensusSide(0.7, 0.649)).toBeNull();
    expect(consensusSide(0.7, 0.3)).toBeNull();
  });
  it("rejects missing or invalid probabilities", () => {
    for (const [a, b] of [[null, 0.7], [0.7, undefined], [NaN, 0.7], [1, 0.7], [0.7, 0]] as const)
      expect(consensusSide(a as any, b as any)).toBeNull();
  });
});

const day = 86400_000, t0 = Date.parse("2026-10-01T00:00:00Z");
const fin = (i: number, a: string, b: string, at: number, sa = 2, sb = 0) =>
  ({ id: `m${i}`, scheduled_at: new Date(at).toISOString(), status: "finished", format: "bo3", team1_id: a, team2_id: b, team1_score: sa, team2_score: sb, tournament: { tier: "b" } });

describe("v6ConsensusProbabilities", () => {
  const hist = Array.from({ length: 8 }, (_, i) => fin(i, "A", i % 2 ? "C" : "B", t0 + i * day));
  const target = { id: "x", scheduled_at: new Date(t0 + 20 * day).toISOString(), team1_id: "A", team2_id: "B", format: "bo3", tournament: { tier: "b" } };
  it("favours the team with the winning record", () => {
    expect(v6ConsensusProbabilities(hist as any, [target], t0 + 19 * day).get("x")!).toBeGreaterThan(0.6);
  });
  it("ignores results inside the 24h embargo and never uses the target result", () => {
    const late = [...hist, fin(99, "B", "A", t0 + 19 * day - CONSENSUS_EMBARGO_MS / 2, 2, 0), { ...fin(100, "B", "A", t0 + 20 * day), id: "x" }];
    expect(v6ConsensusProbabilities(late as any, [target], t0 + 19 * day).get("x"))
      .toBeCloseTo(v6ConsensusProbabilities(hist as any, [target], t0 + 19 * day).get("x")!, 10);
  });
});

const form = (played: number, wins: number) => ({ played, wins, losses: played - wins, lastFive: [] as ("W" | "L")[],
  last30Days: { played, wins }, last90Days: { played, wins }, trend: "stable" as const });
const ins = (p: number, v6: number | null): PregameInsight => ({ type: "insufficient", pickTeamId: null, pickTeamName: null, title: "", reason: "",
  probability1: p, consensusP1: v6, confidenceLabel: "", evidence: [], strengths: [], risks: [], form1: form(10, 7), form2: form(10, 4),
  h2h: { total: 0, team1Wins: 0, team2Wins: 0 }, rank1: null, rank2: null, rankingDate: null, rankingSource: null });
const asOf = Date.parse("2026-11-03T12:00:00Z");

describe("assessPregame Alta confiança", () => {
  it("upgrades an agreeing pair to the consensus tier", () => {
    const r = assessPregame(ins(0.63, 0.7), "A", "B", { asOf });
    expect(r.botViews[0]).toMatchObject({ side: "team1", basis: "consensus" });
    expect(r.summary).toContain("alta confiança");
  });
  it("stays moderate when V6 disagrees or is missing", () => {
    expect(assessPregame(ins(0.63, 0.55), "A", "B", { asOf }).botViews[0]?.basis).toBe("moderate");
    expect(assessPregame(ins(0.63, null), "A", "B", { asOf }).botViews[0]?.basis).toBe("moderate");
  });
  it("never picks against the recorded Elo or with a thin sample", () => {
    expect(assessPregame(ins(0.55, 0.9), "A", "B", { asOf }).botViews[0]?.side).toBeNull();
    const thin = ins(0.7, 0.8); thin.form2 = form(3, 1);
    expect(assessPregame(thin, "A", "B", { asOf }).botViews[0]?.side).toBeNull();
  });
});

describe("consensusElite", () => {
  it("needs both models >= 70% on the agreed side", () => {
    expect(consensusElite(0.72, 0.71)).toBe(true);
    expect(consensusElite(0.25, 0.3)).toBe(true);
    expect(consensusElite(0.69, 0.9)).toBe(false);
    expect(consensusElite(0.8, 0.66)).toBe(false);
    expect(consensusElite(0.8, null)).toBe(false);
  });
});
