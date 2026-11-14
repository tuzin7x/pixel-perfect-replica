/**
 * Audit Z4 (2026-11-14), regressions 5-6: coverage, integrity, choice evidence, edge and publication are
 * separate. A side-less reading with full coverage never claims missing sources; a recorded forecast of
 * a model that is not approved never reads "Modelo validado"; the rubric itself is unchanged.
 */
import { describe, expect, it } from "vitest";
import { gradeEvidence, type EvidenceInput } from "./engine/evidence-level";
import { buildCoverageMatrix } from "./engine/evidence-coverage";
import { evidenceAxes } from "./evidence-axes";
import { ledgerOnlyInsight } from "./recorded-insights";
import type { PregameInsight } from "./engine/pregame";

const K = Date.parse("2026-11-14T08:00:00Z");
const f = (played: number, recent = played) => ({ played, last90Days: { played: recent } });
const rich = (o: Partial<EvidenceInput> = {}): EvidenceInput => ({
  side: "team1", kind: "recorded_model", form1: f(50, 20), form2: f(50, 20), h2hTotal: 4,
  rank1: { position: 2, points: 900 }, rank2: { position: 4, points: 800 }, rankingDate: "2026-11-10", asOf: K - 3600_000,
  modelValidated: true, rostersVerified: true, lineupsVerified: false, ...o,
} as EvidenceInput);

const cov = (o: Record<string, unknown>) => buildCoverageMatrix({
  team1Id: "A", team2Id: "B", team1Name: "Spirit", team2Name: "MOUZ", format: "BO3", kickoff: K,
  history: [], rankOf: () => null, rank1: 2, rank2: 4, rankingDate: "2026-11-10",
  h2h: { total: 4, team1Wins: 2, team2Wins: 2 }, rosterPlayers1: 5, rosterPlayers2: 5,
  rosterObservedAt1: "2026-11-13T00:00:00Z", rosterObservedAt2: "2026-11-13T00:00:00Z",
  restHours1: 48, restHours2: 30, recordedModel: false, mapResults1: 20, mapResults2: 20,
  mapsObservedAt: "2026-11-13T00:00:00Z", playerStatRows: 0, venue: "offline", venueSource: "PandaScore", ...o,
} as Parameters<typeof buildCoverageMatrix>[0]);
const modelFactor = (o: Record<string, unknown>) => cov(o).factors.find(x => x.id === "model")!;

describe("choice evidence vs coverage (audit Z4)", () => {
  it("side=null with abundant data stays at level 0 but never claims the sources are missing", () => {
    const g = gradeEvidence(rich({ side: null }));
    expect(g.level).toBe(0);
    expect(g.label).toBe("Sem nível de evidência");
    expect(g.reasons.join(" ")).not.toMatch(/sem evidência verificável|insuficiente|faltam fontes/i);
    expect(g.reasons.join(" ")).toContain("não indica falta de fontes");
  });
  it("the rubric for a chosen side is unchanged (no extra bars to change a sentence)", () => {
    expect(gradeEvidence(rich()).level).toBe(3);
    expect(gradeEvidence(rich({ modelValidated: false })).level).toBe(2);
  });
});

describe("integrity: forecast, approval and real validation are separate (audit Z4)", () => {
  it("a recorded forecast of a model not approved never reads 'Modelo validado'", () => {
    const m = modelFactor({ recordedModel: true, modelApproved: false, modelVersion: "elo-series-v1" });
    expect(m.label).toBe("Previsão do modelo");
    expect(m.status).toBe("available"); // raw coverage: the forecast exists
    expect(m.detail).toContain("modelo ainda não validado");
    expect(m.detail).not.toMatch(/^Modelo validado/);
    expect(modelFactor({ recordedModel: true, modelApproved: true }).detail).toContain("modelo validado (holdout temporal ou teste prospectivo)");
    expect(modelFactor({ recordedModel: true }).detail).toContain("validação não avaliada");
  });
  it("no forecast is a real gap, with the known cause, and never mentions a holdout it did not evaluate", () => {
    const none = modelFactor({ recordedModel: false, modelGap: "no_prediction" });
    expect(none.status).toBe("missing");
    expect(none.detail).toBe("Nenhuma previsão registrada para este jogo");
    expect(none.detail).not.toMatch(/holdout/i);
    expect(modelFactor({ recordedModel: false, modelGap: "integrity_failed" }).detail).toContain("não passou na checagem pré-jogo (horário ou identidade/ordem dos times)");
    expect(modelFactor({ recordedModel: false, modelGap: "integrity_failed" }).detail).not.toContain("outros times");
    expect(modelFactor({ recordedModel: false, modelGap: "invalid_probability" }).detail).toContain("probabilidade inválida");
  });
  it("coverage percent is unchanged by the approval (it counts sources, never a chance to win)", () => {
    expect(cov({ recordedModel: true, modelApproved: false }).coveragePct).toBe(cov({ recordedModel: true, modelApproved: true }).coveragePct);
  });
});

describe("the five axes (audit Z4)", () => {
  // A tier-S pair: ten verified series each (the ledger-only placeholder has none).
  const form10 = { played: 10, wins: 6, losses: 4, lastFive: [], last30Days: { played: 4, wins: 2 }, last90Days: { played: 10, wins: 6 }, trend: "stable" } as PregameInsight["form1"];
  const dossier = (o: Partial<PregameInsight>): PregameInsight => ({
    ...ledgerOnlyInsight({ side: "team1", percent: 60, source: "model", validated: false, recordedAt: "x", basis: "model" }),
    frozenBotPick: null, coverage: cov({ recordedModel: false, modelGap: "no_prediction" }), form1: form10, form2: form10, ...o,
  });
  it("tier-S without a forecast: full coverage, integrity gap, no choice, edge not evaluated, publication waiting", () => {
    const axes = Object.fromEntries(evidenceAxes(dossier({}), "Aguardando janela").map(a => [a.id, a.value]));
    expect(axes["coverage"]).toMatch(/fontes disponíveis/);
    expect(axes["integrity"]).toBe("nenhuma previsão registrada para este jogo");
    expect(axes["choice"]).toContain("não é falta de fontes");
    expect(axes["edge"]).toBe("não avaliada: sem previsão registrada do modelo");
    expect(axes["publication"]).toBe("Aguardando janela");
  });
  it("a balanced recorded forecast says what it says, without claiming missing data", () => {
    const a = { kind: "recorded_model", probability1: 0.52, probability2: 0.48, validatedModel: false, evidenceCount: 5, confidence: "indeterminada",
      summary: "", botViews: [{ mode: "ai", side: null, label: "7x", basis: "hypothesis", evidence: [] }] } as unknown as NonNullable<PregameInsight["assessment"]>;
    const axes = Object.fromEntries(evidenceAxes(dossier({ assessment: a }), "Skippar").map(x => [x.id, x.value]));
    expect(axes["integrity"]).toBe("previsão gravada antes do jogo · modelo ainda não validado");
    expect(axes["edge"]).toContain("52%");
    expect(axes["choice"]).toContain("sem lado escolhido");
  });
  it("short history (R15 cut): the choice axis says so instead of 'não é falta de fontes' (review 2026-11-14)", () => {
    const choice = (played: number) => evidenceAxes(dossier({ form2: { ...form10, played } }), "Skippar").find(a => a.id === "choice")!.value;
    expect(choice(4)).toBe("sem lado escolhido: não se aplica (histórico curto: menos de 5 séries de uma equipe)");
    expect(choice(4)).not.toContain("não é falta de fontes");
    expect(choice(5)).toBe("sem lado escolhido: não se aplica (não é falta de fontes)");
  });
});
