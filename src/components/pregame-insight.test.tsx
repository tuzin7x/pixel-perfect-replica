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
