import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PregameInsight } from "@/lib/engine/pregame";
import type { TransparentAssessment } from "@/lib/engine/transparent-assessment";
import { eloDiffersFromPick, PregameInsightPanel } from "./pregame-insight";

// These tests cover the board states of a running bot; the p14 pause has its own tests (publication-state).
vi.mock("@/lib/bot-pause", () => ({ BOT_PICKS_PAUSED: false }));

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
    expect(n).toContain("Sem previsão Elo registrada: o Elo não avaliou a vantagem (o histórico das equipes existe).");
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

  // Third review round (2026-11-14).
  const why = (ins: PregameInsight) => render(<PregameInsightPanel insight={ins} team1Name="Spirit" team2Name="MOUZ" tz="UTC" kickoffMs={kickoff} />)
    .container.querySelector("[data-fact='strengths'] li")!.textContent!;
  const blocked = (eloBlock: "short_sample" | "rank_conflict", p1: number) => ({ ...candidate(), strengths: [], frozenBotPick: null,
    assessment: { ...assessment, kind: "recorded_model", probability1: p1, probability2: 1 - p1, eloBlock,
      botViews: [{ mode: "ai", side: null, label: "7x Intelligence AI", basis: "hypothesis", evidence: [] }] } } as unknown as PregameInsight);

  it("a recorded Elo of >= 60% blocked by the sample gates or the ranking says so, never 'no side has enough edge'", () => {
    const s = why(blocked("short_sample", 0.7));
    expect(s).toBe("O Elo registrado dá 70% para Spirit, mas o histórico é curto para um palpite (mínimo de 5 séries por equipe e 2 nos últimos 90 dias).");
    expect(why(blocked("short_sample", 0.3))).toContain("dá 70% para MOUZ");
    const r = why(blocked("rank_conflict", 0.65));
    expect(r).toBe("O Elo registrado dá 65% para Spirit, mas o ranking Valve recente contradiz fortemente esse lado: o Elo não sustenta um palpite.");
    for (const t of [s, r]) expect(t).not.toContain("não deu a nenhum lado");
    // under an ML pick on the other side: the Elo's own block, next to the model that made the pick
    const ml = { ...blocked("rank_conflict", 0.65), ...{ frozenBotPick: insight("ml", 62).frozenBotPick }, ledgerState: { kind: "pick" } } as PregameInsight;
    const m = why(ml);
    expect(m).toContain("O palpite registrado vem do modelo de Machine Learning");
    expect(m).toContain("O Elo registrado dá 65% para Spirit, mas o ranking Valve recente contradiz");
  });

  it("an Elo-tier pick recorded before the gate removed the side keeps 'registrado antes do jogo', never a denial", () => {
    for (const basis of ["model", "moderate", "consensus"]) {
      const ins = { ...insight("model", 63), frozenBotPick: { ...insight("model", 63).frozenBotPick!, basis }, ledgerState: { kind: "pick" }, strengths: [],
        agreementGate: { removed: true, ensembleSide: 0.457, reason: "x" } } as unknown as PregameInsight;
      const { container } = render(<PregameInsightPanel insight={ins} team1Name="Spirit" team2Name="MOUZ" tz="UTC" kickoffMs={kickoff} />);
      expect(container.textContent).toContain("Palpite Qualificado por 7x");
      const w = container.querySelector("[data-fact='strengths'] li")!.textContent!;
      expect(w).toBe("Palpite registrado antes do jogo (acima); a análise atual não lista fatores desta equipe.");
      expect(w).not.toMatch(/discordam|não sustenta|não deu a nenhum lado/);
    }
  });

  it("the gate with the ensemble on the SAME side below 55% is not called a disagreement", () => {
    const base = { ...candidate(), strengths: [], frozenBotPick: null,
      assessment: { ...assessment, kind: "recorded_model", probability1: 0.62, probability2: 0.38,
        botViews: [{ mode: "ai", side: null, label: "7x Intelligence AI", basis: "hypothesis", evidence: [] }] } } as unknown as PregameInsight;
    const same = why({ ...base, agreementGate: { removed: true, ensembleSide: 0.53, reason: "x" } } as PregameInsight);
    expect(same).toBe("O ensemble dá só 53% ao lado do Elo (mínimo 55%): o filtro de concordância retira o palpite do Elo.");
    expect(same).not.toContain("discordam");
    expect(why({ ...base, agreementGate: { removed: true, ensembleSide: 0.457, reason: "x" } } as PregameInsight))
      .toBe("O Elo e o ensemble discordam sobre o lado: o Elo não sustenta um palpite.");
  });

  it("an Elo found but refused by the pre-game check is never 'sem previsão Elo registrada'", () => {
    const refused = { ...candidate(), strengths: [], frozenBotPick: null, modelGap: "integrity_failed",
      assessment: { ...assessment, kind: "neutral", probability1: 0.5, probability2: 0.5,
        botViews: [{ mode: "ai", side: null, label: "7x Intelligence AI", basis: "hypothesis", evidence: [] }] } } as unknown as PregameInsight;
    const t = render(<PregameInsightPanel insight={refused} team1Name="Spirit" team2Name="MOUZ" tz="UTC" kickoffMs={kickoff} />).container.textContent!;
    expect(t).toContain("A previsão Elo encontrada não passou na checagem pré-jogo (horário ou times) e não foi usada");
    expect(t).toContain("Sem estimativa: a previsão Elo encontrada não foi usada e a forma recente não separa as equipes.");
    expect(t).not.toMatch(/[Ss]em previsão Elo registrada|nenhuma previsão Elo registrada/);
    expect(why({ ...refused, modelGap: "invalid_probability" } as PregameInsight)).toContain("tem probabilidade inválida e não foi usada");
  });

  it("under an ML pick without any Elo, the text speaks of the Elo alone (never 'a vantagem não foi avaliada')", () => {
    const ins = { ...insight("ml", 66), ledgerState: { kind: "pick" }, strengths: [],
      assessment: { ...assessment, kind: "neutral", probability1: 0.5, probability2: 0.5, botViews: [] } } as unknown as PregameInsight;
    const w = why(ins);
    expect(w).toBe("O palpite registrado vem do modelo de Machine Learning, que não lista fatores por equipe. Sem previsão Elo registrada: o Elo não avaliou a vantagem (o histórico das equipes existe).");
    expect(w).not.toContain("a vantagem não foi avaliada");
  });

  it("pins the two history cuts: 5 series for 'histórico curto' (R15) and 3 to compare the form", () => {
    const neutralWith = (played: number) => ({ ...candidate(), strengths: [], frozenBotPick: null,
      form2: { ...form, played, last90Days: { wins: 1, played } },
      assessment: { ...assessment, kind: "neutral", probability1: 0.5, probability2: 0.5,
        botViews: [{ mode: "ai", side: null, label: "7x Intelligence AI", basis: "hypothesis", evidence: [] }] } } as unknown as PregameInsight);
    const text = (played: number) => render(<PregameInsightPanel insight={neutralWith(played)} team1Name="Spirit" team2Name="MOUZ" tz="UTC" kickoffMs={kickoff} />).container.textContent!;
    expect(text(4)).toContain("Histórico curto e sem previsão Elo registrada");
    expect(text(4)).toContain("a forma recente não separa as equipes"); // 4 series: the form WAS compared
    expect(text(5)).toContain("Sem previsão Elo registrada: o Elo não avaliou a vantagem (o histórico das equipes existe).");
    expect(text(5)).not.toContain("Histórico curto");
    expect(text(2)).toContain("histórico curto demais para comparar a forma (menos de 3 séries de uma equipe)");
    expect(text(3)).not.toContain("histórico curto demais para comparar a forma");
  });
});

describe("p11 lean on the match page (owner report 2026-11-15)", () => {
  it("a recorded lean is never 'Palpite qualificado': the header says it is a lean on a balanced match", () => {
    const lean = { ...insight("model", 51.2), frozenBotPick: { side: "team1", percent: 51.2, probability: 0.512, source: "form", validated: false,
      recordedAt: "2026-11-15T05:00:13Z", basis: "lean" } } as unknown as PregameInsight;
    const { container } = render(<PregameInsightPanel insight={lean} team1Name="Spirit" team2Name="FURIA" tz="UTC" />);
    expect(container.textContent).not.toContain("Palpite qualificado");
    expect(container.textContent).not.toContain("Palpite Qualificado por 7x");
    expect(screen.getByText("Inclinação do 7x · jogo equilibrado")).toBeTruthy();
    expect(container.textContent).toContain("Palpite 7x · inclinação (baixa confiança)");
  });
  it("a qualified pick keeps its header", () => {
    const { container } = render(<PregameInsightPanel insight={insight("model", 63)} team1Name="Spirit" team2Name="FURIA" tz="UTC" />);
    expect(container.textContent).toContain("Palpite Qualificado por 7x");
  });
});

