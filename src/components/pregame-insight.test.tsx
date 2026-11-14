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
});
