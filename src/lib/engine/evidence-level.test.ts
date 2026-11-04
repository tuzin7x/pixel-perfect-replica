import { describe, expect, it } from "vitest";
import { gradeEvidence, modelPassedHoldout, rankingFresh, type EvidenceInput } from "./evidence-level";
import { assessPregame } from "./transparent-assessment";
import type { PregameInsight } from "./pregame";

const KICKOFF = Date.parse("2026-11-03T19:00:00Z");
const f = (played: number, recent = played) => ({ played, last90Days: { played: recent } });
const base = (o: Partial<EvidenceInput> = {}): EvidenceInput => ({
  side: "team1", kind: "exploratory_form", form1: f(8), form2: f(8), h2hTotal: 1,
  rank1: null, rank2: null, rankingDate: null, asOf: KICKOFF, ...o,
});

describe("evidence rubric (0–3 bars)", () => {
  it("0 bars without a selected team, even with lots of data", () => {
    expect(gradeEvidence(base({ side: null })).level).toBe(0);
    expect(gradeEvidence(base({ kind: "neutral" })).level).toBe(0);
  });
  it("1 bar for null/minimal samples and preliminary leans", () => {
    expect(gradeEvidence(base({ form1: f(0), form2: f(0) })).level).toBe(1);
    expect(gradeEvidence(base({ kind: "preliminary", form1: f(2), form2: f(1) })).level).toBe(1);
    expect(gradeEvidence(base({ form1: f(4), form2: f(10) })).level).toBe(1);
  });
  it("1 bar when recent activity is missing on one side (stale form)", () => {
    expect(gradeEvidence(base({ form2: f(9, 1) })).level).toBe(1);
  });
  it("1 bar without corroboration; a stale ranking does not count", () => {
    expect(gradeEvidence(base({ h2hTotal: 0 })).level).toBe(1);
    const stale = base({ h2hTotal: 0, rank1: { position: 5 }, rank2: { position: 9 }, rankingDate: "2026-08-01" });
    expect(gradeEvidence(stale).level).toBe(1);
  });
  it("a ranking published after kickoff is future data and is ignored", () => {
    expect(rankingFresh("2026-11-04", KICKOFF)).toBe(false);
    expect(rankingFresh("2026-10-20", KICKOFF)).toBe(true);
  });
  it("H2H comes from the same results base: never independent corroboration", () => {
    const r = gradeEvidence(base({ h2hTotal: 5 }));
    expect(r.level).toBe(1);
    expect(r.reasons.join(" ")).toContain("não conta como fonte independente");
  });
  it("2 bars with robust bilateral coverage and one corroborating source", () => {
    expect(gradeEvidence(base({ lineupsVerified: true })).level).toBe(2);
    expect(gradeEvidence(base({ rostersVerified: true })).level).toBe(2);
    expect(gradeEvidence(base({ h2hTotal: 0, rank1: { position: 5 }, rank2: { position: 9 }, rankingDate: "2026-10-27" })).level).toBe(2);
  });
  it("serious inconsistency (fresh ranking strongly against the pick) caps at 1", () => {
    const r = gradeEvidence(base({ rank1: { position: 40 }, rank2: { position: 3 }, rankingDate: "2026-10-27" }));
    expect(r.level).toBe(1);
  });
  it("3 bars only for a recorded model with a passed temporal holdout", () => {
    const strong = base({ form1: f(12), form2: f(15), h2hTotal: 2, lineupsVerified: true, rank1: { position: 4 }, rank2: { position: 8 }, rankingDate: "2026-10-27" });
    expect(gradeEvidence({ ...strong, kind: "exploratory_form" }).level).toBe(2);
    expect(gradeEvidence({ ...strong, kind: "recorded_model", modelValidated: false }).level).toBe(2);
    expect(gradeEvidence({ ...strong, kind: "recorded_model", modelValidated: true }).level).toBe(3);
    expect(gradeEvidence({ ...strong, kind: "recorded_model", modelValidated: true, rankingDate: null }).level).toBe(2);
  });
  it("holdout gate: >=40 samples and Brier <= 0.25", () => {
    expect(modelPassedHoldout(40, 0.24)).toBe(true);
    expect(modelPassedHoldout(39, 0.2)).toBe(false);
    expect(modelPassedHoldout(100, 0.26)).toBe(false);
    expect(modelPassedHoldout(null, null)).toBe(false);
    expect(modelPassedHoldout(40, -0.01)).toBe(false);
    expect(modelPassedHoldout(40.5, 0.2)).toBe(false);
  });
  it("is deterministic", () => {
    expect(gradeEvidence(base())).toEqual(gradeEvidence(base()));
  });
});

describe("assessment carries the grade", () => {
  const form = (played: number, wins: number) => ({ played, wins, losses: played - wins, lastFive: [] as ("W" | "L")[],
    last30Days: { played, wins }, last90Days: { played, wins }, trend: "stable" as const });
  const insight = (a: number, aw: number, b: number, bw: number, h2h = 0): PregameInsight => ({
    type: "insufficient", pickTeamId: null, pickTeamName: null, title: "", reason: "", probability1: null,
    confidenceLabel: "", evidence: [], strengths: [], risks: [], form1: form(a, aw), form2: form(b, bw),
    h2h: { total: h2h, team1Wins: 0, team2Wins: 0 }, rank1: null, rank2: null, rankingDate: null, rankingSource: null,
  });
  it("exploratory form with only H2H stays at 1 bar (H2H is not an independent source)", () => {
    expect(assessPregame(insight(8, 7, 8, 2, 1), "A", "B", { asOf: KICKOFF }).evidenceGrade?.level).toBe(1);
    expect(assessPregame(insight(8, 7, 8, 2, 0), "A", "B", { asOf: KICKOFF }).evidenceGrade?.level).toBe(1);
  });
  it("no evidence -> 0 bars", () => {
    expect(assessPregame(insight(0, 0, 0, 0), "A", "B", { asOf: KICKOFF }).evidenceGrade?.level).toBe(0);
  });
});
