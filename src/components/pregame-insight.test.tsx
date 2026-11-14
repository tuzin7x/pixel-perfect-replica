import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { PregameInsight } from "@/lib/engine/pregame";
import type { TransparentAssessment } from "@/lib/engine/transparent-assessment";
import { eloDiffersFromPick, PregameInsightPanel } from "./pregame-insight";

const form = { wins: 6, losses: 4, played: 10, last30Days: { wins: 3, played: 5 }, last90Days: { wins: 6, played: 10 }, trend: "stable" };
const assessment: TransparentAssessment = {
  probability1: 0.56, probability2: 0.44, kind: "recorded_model", evidenceCount: 3,
  confidence: "moderada", summary: "", botViews: [], validatedModel: false,
};

function insight(basis: "ml" | "ensemble" | "model", percent: number): PregameInsight {
  return {
    type: "model", probability1: 0.56, reason: "", form1: form, form2: form,
    h2h: { total: 0, team1Wins: 0, team2Wins: 0 }, strengths: [], risks: [], evidence: [],
    assessment,
    frozenBotPick: { side: "team1", percent, source: "model", validated: false, recordedAt: "2026-11-09T10:00:00Z", basis },
  } as unknown as PregameInsight;
}

describe("Elo identificado na análise pré-jogo", () => {
  it("labels the Elo as another model, in muted colour, when the ML/ensemble pick % differs", () => {
    const { container } = render(<PregameInsightPanel insight={insight("ensemble", 68.2)} team1Name="Alpha" team2Name="Beta" tz="UTC" />);
    expect(screen.getByText("Elo registrado: outro modelo, não é o % do palpite acima.")).toBeTruthy();
    const elo = container.querySelector("[data-elo-other-model]") as HTMLElement;
    expect(elo.textContent).toBe("56,0% / 44,0%");
    expect(elo.className).toContain("text-muted-foreground");
    expect(elo.className).not.toContain("text-primary");
  });

  it("keeps the usual Elo legend and colour when the pick is the Elo itself", () => {
    const { container } = render(<PregameInsightPanel insight={insight("model", 56)} team1Name="Alpha" team2Name="Beta" tz="UTC" />);
    expect(screen.queryByText(/outro modelo/)).toBeNull();
    expect(screen.getByText(/Estimativa Elo registrada antes do jogo/)).toBeTruthy();
    expect(container.querySelector("[data-elo-other-model]")).toBeNull();
    expect(screen.getByText("56,0% / 44,0%").className).toContain("text-primary");
  });

  it("compares the pick with the Elo of the SAME side at display precision", () => {
    const ml = { name: "Beta", percent: 44, kind: "ml", title: "" } as const;
    expect(eloDiffersFromPick(ml, assessment, "team2")).toBe(false);
    expect(eloDiffersFromPick(ml, assessment, "team1")).toBe(true);
    expect(eloDiffersFromPick({ ...ml, percent: null }, assessment, "team2")).toBe(false);
    expect(eloDiffersFromPick({ ...ml, kind: "moderate", percent: 70 }, assessment, "team2")).toBe(false);
    expect(eloDiffersFromPick(ml, { ...assessment, kind: "exploratory_form" }, "team1")).toBe(false);
    expect(eloDiffersFromPick(null, assessment, "team1")).toBe(false);
  });
});

describe("audit Z3/Z4: no unrecorded candidate is shown as a pick, and the header says why", () => {
  const kickoff = Date.parse("2099-01-01T12:00:00Z");
  const candidate = (): PregameInsight => ({
    ...insight("model", 60), frozenBotPick: null, ledgerState: null,
    assessment: { ...assessment, probability1: 0.7, probability2: 0.3,
      botViews: [{ mode: "ai", side: "team1", label: "7x Intelligence AI", basis: "model", evidence: ["Elo 70%."] }] },
  } as unknown as PregameInsight);

  it("a model side without a ledger record is a 'candidate (not recorded)', never 'PALPITE:'", () => {
    const { container } = render(<PregameInsightPanel insight={candidate()} team1Name="Spirit" team2Name="MOUZ" tz="UTC" kickoffMs={kickoff} />);
    expect(container.textContent).toContain("Candidato do modelo (não registrado): Spirit");
    expect(container.textContent).not.toContain("PALPITE:");
    expect(container.querySelector("[data-bot-signal]")).toBeNull(); // no green pick signal
    // far from kickoff: waiting for the window, not "Skippar" and not "evidência insuficiente"
    expect(container.textContent).toContain("Aguardando janela");
    expect(container.textContent).not.toMatch(/evidência insuficiente/);
    expect(container.querySelector("[data-axes]")!.textContent).toContain("Publicação");
  });

  it("a recorded no-odd abstention keeps its reason on the match page", () => {
    const ins = { ...candidate(), ledgerState: { kind: "abstained", cause: "no_polymarket_odd", unavailable: [] } } as PregameInsight;
    const { container } = render(<PregameInsightPanel insight={ins} team1Name="Spirit" team2Name="MOUZ" tz="UTC" kickoffMs={kickoff} />);
    expect(container.textContent).toContain("Sem odd · sem palpite");
    expect(container.textContent).toContain("sem odd verificada na Polymarket até 1 h antes");
  });

  // Review of audit Z3/Z4 (2026-11-14): the real summary text, not an empty reason.
  const PICK_WORDS = /palpite (moderado|de alta confiança) em|é a seleção do modelo/;
  it("without a recorded pick the summary never calls the candidate a 'palpite' (R18), with or without an abstention", () => {
    const real = { ...candidate(), reason: "7x Intelligence AI: palpite moderado em Spirit (modelo pré-jogo, evidência baixa). Não há garantia de vitória." } as PregameInsight;
    for (const ins of [real, { ...real, ledgerState: { kind: "abstained", cause: "no_polymarket_odd", unavailable: [] } } as PregameInsight]) {
      const { container } = render(<PregameInsightPanel insight={ins} team1Name="Spirit" team2Name="MOUZ" tz="UTC" kickoffMs={kickoff} />);
      const pick = container.querySelector("[data-fact='pick']")!.textContent!;
      expect(pick).not.toMatch(PICK_WORDS);
      expect(pick).toContain("candidato do modelo em Spirit (não registrado)");
    }
  });
  it("no side: the strengths and the legend give the real cause, never 'faltam dados' / 'dados insuficientes' (R29)", () => {
    const balanced = { ...candidate(), strengths: [], reason: "7x Intelligence AI: sem palpite recomendado. A previsão registrada não deu vantagem suficiente a nenhum lado.",
      assessment: { ...assessment, kind: "recorded_model", probability1: 0.52, probability2: 0.48,
        botViews: [{ mode: "ai", side: null, label: "7x Intelligence AI", basis: "hypothesis", evidence: [] }] } } as unknown as PregameInsight;
    const a = render(<PregameInsightPanel insight={balanced} team1Name="Spirit" team2Name="MOUZ" tz="UTC" kickoffMs={kickoff} />).container.textContent!;
    expect(a).toContain("O Elo registrado não deu a nenhum lado vantagem suficiente para um palpite.");
    expect(a).not.toMatch(/Faltam dados|Dados insuficientes/);
    const gate = { ...balanced, agreementGate: { removed: true, ensembleSide: 0.4, reason: "x" } } as PregameInsight;
    expect(render(<PregameInsightPanel insight={gate} team1Name="Spirit" team2Name="MOUZ" tz="UTC" kickoffMs={kickoff} />).container.textContent)
      .toContain("O Elo e o ensemble discordam sobre o lado");
    const neutral = { ...balanced, assessment: { ...balanced.assessment!, kind: "neutral" } } as PregameInsight;
    const n = render(<PregameInsightPanel insight={neutral} team1Name="Spirit" team2Name="MOUZ" tz="UTC" kickoffMs={kickoff} />).container.textContent!;
    expect(n).toContain("Sem previsão Elo registrada: a vantagem não foi avaliada (o histórico das equipes existe).");
    expect(n).toContain("a forma recente não separa as equipes"); // 10 series each: the form WAS compared
    expect(n).not.toMatch(/Faltam dados|Dados insuficientes/);
  });

  // Review 2026-11-14: the list of reasons only holds the Elo side's case, so it is empty under every
  // ML/ensemble pick; the text must never deny the recorded pick shown above it.
  it("under a recorded ML or ensemble pick the reasons name that model and speak of the Elo alone", () => {
    for (const [basis, model] of [["ml", "modelo de Machine Learning"], ["ensemble", "ensemble de modelos"]] as const) {
      for (const removed of [false, true]) {
        const ins = { ...insight(basis, 66), ledgerState: { kind: "pick" }, strengths: [],
          agreementGate: removed ? { removed: true, ensembleSide: 0.4, reason: "x" } : null } as unknown as PregameInsight;
        const { container } = render(<PregameInsightPanel insight={ins} team1Name="Spirit" team2Name="MOUZ" tz="UTC" kickoffMs={kickoff} />);
        expect(container.textContent).toContain("Palpite Qualificado por 7x");
        const why = container.querySelector("[data-fact='strengths']")!.textContent!;
        expect(why).toContain("O palpite registrado vem do " + model);
        expect(why).toContain(removed ? "O Elo e o ensemble discordam sobre o lado" : "O Elo registrado não deu a nenhum lado");
        expect(why).not.toMatch(/nenhum lado tem vantagem que sustente|A previsão registrada não deu/);
      }
    }
  });

  it("short history: the texts say so, never 'o histórico existe' or 'a forma não separa' (R15, R29)", () => {
    const thin = { wins: 1, losses: 0, played: 1, last30Days: { wins: 1, played: 1 }, last90Days: { wins: 1, played: 1 }, trend: "stable" };
    const short = { ...candidate(), strengths: [], form2: thin, reason: "",
      assessment: { ...assessment, kind: "neutral", probability1: 0.5, probability2: 0.5,
        botViews: [{ mode: "ai", side: null, label: "7x Intelligence AI", basis: "hypothesis", evidence: [] }] } } as unknown as PregameInsight;
    const t = render(<PregameInsightPanel insight={short} team1Name="Spirit" team2Name="MOUZ" tz="UTC" kickoffMs={kickoff} />).container.textContent!;
    expect(t).toContain("histórico curto demais para comparar a forma");
    expect(t).toContain("Histórico curto e sem previsão Elo registrada");
    expect(t).not.toMatch(/a forma recente não separa|o histórico das equipes existe|não é falta de dados|não falta de evidência/);
  });
});
