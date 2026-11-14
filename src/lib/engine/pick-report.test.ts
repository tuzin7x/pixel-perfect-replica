import { describe, expect, it } from "vitest";
import { buildPickReport } from "./pick-report";

const now = Date.parse("2026-11-13T20:00:00Z");
const fx = (status = "upcoming") => ({ id: "m1", team1_id: "A", team2_id: "B", team1Name: "Alpha", team2Name: "Bravo", status, scheduled_at: "2026-11-13T21:00:00Z" });
const op = (o: any) => ({ match_id: "m1", team1_id: "A", team2_id: "B", scheduled_at: "2026-11-13T21:00:00Z", recorded_at: "2026-11-13T18:00:00Z",
  kind: "recorded_model", outcome: "pending", reference_odds: 1.6, reference_odds_source: "Polymarket CLOB", reference_odds_captured_at: "2026-11-13T18:00:00Z", ...o });
const inputs = (x: any) => ({ policyVersion: "p10-2026-11-13", form1: { played: 10, wins: 7 }, form2: { played: 10, wins: 4 }, h2h: { total: 2, team1Wins: 1, team2Wins: 1 },
  rank1: { position: 12 }, rank2: { position: 40 }, ...x });

describe("deterministic pick report (audit)", () => {
  it("Elo pick: exact probability, odd, model signals and context labelled as context", () => {
    const r = buildPickReport(op({ picked_team_id: "A", basis: "model", inputs: inputs({ probability1: 0.6634, ensembleP1: 0.61, consensusP1: 0.58 }) }), fx(), now);
    expect(r).toMatchObject({ status: "pick", team: "Alpha", basis: "model", policyVersion: "p10-2026-11-13" });
    expect(r.probability).toBeCloseTo(0.6634, 6);
    expect(r.odd!.impliedProbability).toBeCloseTo(0.625, 6);
    expect(r.paragraphs[0]).toContain("Alpha com 66,3%");
    expect(r.context.every((c) => c.includes("não entrou no cálculo"))).toBe(true);
    expect(r.signals.map((s) => s.family)).toEqual(["Elo de séries", "V6 (consenso)", "ensemble"]);
  });
  it("one signal per model family: correlated versions are never counted as separate evidence (re-audit item 16)", () => {
    const r = buildPickReport(op({ picked_team_id: "B", basis: "ml", inputs: inputs({ probability1: 0.35, mlVersion: "lgbm-v2-20261114-886008b5",
      eloProbability1: 0.45, ensembleP1: 0.4, consensusP1: 0.42, ensembleV2P1: 0.39, mlVersions: ["logreg-20261114-2fcf7fe3", "lgbm-20261114-064d5234"] }) }), fx(), now);
    const fams = r.signals.map((s) => s.family);
    expect(fams).toEqual(["Elo de séries", "V6 (consenso)", "ensemble", "Machine Learning"]);
    expect(new Set(fams).size).toBe(fams.length);
    expect(r.forPick.length + r.againstPick.filter((x) => !x.startsWith("Lacuna")).length).toBeLessThanOrEqual(fams.length + 2);
  });
  it("ML pick on team2: probability oriented to the pick and the ML version named", () => {
    const r = buildPickReport(op({ picked_team_id: "B", basis: "ml", inputs: inputs({ probability1: 0.3, mlVersion: "lgbm-v2-20261113-aaaa", eloProbability1: 0.55 }) }), fx(), now);
    expect(r).toMatchObject({ status: "pick", team: "Bravo", model: "lgbm-v2-20261113-aaaa" });
    expect(r.probability).toBeCloseTo(0.7, 6);
    expect(r.againstPick.join(" ")).toContain("Elo de séries: 55,0% para o adversário");
  });
  it("ensemble pick: the ensemble version is the model", () => {
    const r = buildPickReport(op({ picked_team_id: "A", basis: "ensemble", inputs: inputs({ probability1: 0.67, ensembleVersion: "ensemble-v1/elo-glicko-ctx", ensembleP1: 0.67 }) }), fx(), now);
    expect(r).toMatchObject({ status: "pick", model: "ensemble-v1/elo-glicko-ctx" });
  });
  it("abstention without odd says so and never shows a pick", () => {
    const r = buildPickReport(op({ picked_team_id: null, basis: "hypothesis", outcome: "abstained", reference_odds: null,
      inputs: inputs({ marketGate: { reason: "no_polymarket_odd", side: "team1" }, unavailable: [] }) }), fx(), now);
    expect(r.status).toBe("abstain");
    expect(r.team).toBeNull();
    expect(r.abstentionReason).toContain("odd verificada da Polymarket");
  });
  it("a no-odd abstention whose side came from the ML fallback shows the ML number as ML, and the Elo as Elo", () => {
    // Recorder (p8+): basis "hypothesis", probability1 = the ML forecast, eloProbability1 = the Elo.
    const r = buildPickReport(op({ picked_team_id: null, basis: "hypothesis", outcome: "pending", reference_odds: null,
      inputs: inputs({ marketGate: { reason: "no_polymarket_odd", side: "team1", basis: "ml" }, unavailable: [],
        probability1: 0.742, eloProbability1: 0.551, mlVersion: "lgbm_v2-20261113-abcd1234", ensembleP1: 0.6 }) }), fx(), now);
    // No pick: signals are oriented to slot 2, so P(team 1) = 1 - pickedSideProbability.
    const by = Object.fromEntries(r.signals.map((x) => [x.family, 1 - x.pickedSideProbability]));
    expect(by["Elo de séries"]).toBeCloseTo(0.551, 6);
    expect(by["Machine Learning"]).toBeCloseTo(0.742, 6);
    expect(r.paragraphs.join(" ")).not.toContain("Elo de séries 74,2%");
    // the same for an ensemble fallback
    const e = buildPickReport(op({ picked_team_id: null, basis: "hypothesis", outcome: "pending", reference_odds: null,
      inputs: inputs({ marketGate: { reason: "no_polymarket_odd", side: "team2", basis: "ensemble" }, unavailable: [],
        probability1: 0.31, eloProbability1: 0.47, ensembleVersion: "ensemble-v1/elo-glicko-ctx", ensembleP1: 0.31 }) }), fx(), now);
    expect(Object.fromEntries(e.signals.map((x) => [x.family, 1 - x.pickedSideProbability]))["Elo de séries"]).toBeCloseTo(0.47, 6);
  });
  it("abstention with a missing input (policy p10) names the missing input", () => {
    const r = buildPickReport(op({ picked_team_id: null, outcome: "abstained", reference_odds: null, inputs: inputs({ unavailable: ["ml"] }) }), fx(), now);
    expect(r.abstentionReason).toContain("não estavam disponíveis");
    expect(r.gaps.join(" ")).toContain("previsão de ML");
  });
  it("live match with a contrary re-analysis: the report still explains the recorded pick (it never reads a re-analysis)", () => {
    const r = buildPickReport(op({ picked_team_id: "A", basis: "model", inputs: inputs({ probability1: 0.62 }) }), fx("live"), now);
    expect(r.team).toBe("Alpha");
    expect(r.liveNote).toContain("Uma reanálise depois não muda o palpite");
  });
  it("no opinion yet: explains when the record opens; void: says it does not count", () => {
    expect(buildPickReport(null, fx(), now).paragraphs[0]).toContain("3 horas antes");
    expect(buildPickReport(op({ picked_team_id: "A", outcome: "void", void_detail: "time trocado", inputs: {} }), fx(), now).status).toBe("void");
  });
});

describe("explainer has no paid LLM call", () => {
  it("the server function never calls the Lovable AI gateway and reads the official opinion", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/lib/ai-pick-explainer.functions.ts", "utf8");
    expect(src).not.toMatch(/ai\.gateway|LOVABLE_API_KEY|fetch\(/);
    expect(src).toContain('from("pregame_opinions")');
    expect(src).toContain("buildPickReport");
  });
});
