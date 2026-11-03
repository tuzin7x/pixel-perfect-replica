import { describe, expect, it } from "vitest";
import { pickDisplay } from "./pick-display";
import type { TransparentAssessment } from "@/lib/engine/transparent-assessment";

const a = (kind: TransparentAssessment["kind"], side: "team1" | "team2" | null,
  basis: "model" | "form" | "hypothesis" = "form"): TransparentAssessment => ({
  probability1: 0.5, probability2: 0.5, kind, evidenceCount: 2, confidence: "baixa", summary: "",
  botViews: [{ mode: "ai", side, label: "CS2 Intelligence AI", evidence: [], basis }],
});

describe("card pick badge", () => {
  it("calls only a recorded model 'Modelo'", () => {
    expect(pickDisplay(a("recorded_model", "team2", "model"))).toMatchObject({ side: "team2", tier: "model", label: "Modelo" });
  });
  it("marks form-based picks as exploratory and 1–2 series picks as preliminary", () => {
    expect(pickDisplay(a("exploratory_form", "team1")).tier).toBe("exploratory");
    expect(pickDisplay(a("preliminary", "team1")).tier).toBe("preliminary");
  });
  it("has no pick without assessment, side, or with a hypothesis basis", () => {
    expect(pickDisplay(undefined).tier).toBe("none");
    expect(pickDisplay(a("neutral", null)).label).toBe("Sem palpite fundamentado");
    expect(pickDisplay(a("exploratory_form", "team1", "hypothesis")).side).toBeNull();
  });
  it("maps the rubric to bars conservatively", () => {
    const g = (level: 0 | 1 | 2 | 3) => ({ level, label: "Baixa evidência" as const, reasons: [] });
    expect(pickDisplay(undefined).level).toBe(0);
    expect(pickDisplay({ ...a("exploratory_form", "team1"), evidenceGrade: g(2) }).level).toBe(2);
    // Non-model picks never reach 3 bars; preliminary is always 1; missing grade falls back to 1.
    expect(pickDisplay({ ...a("exploratory_form", "team1"), evidenceGrade: g(3) }).level).toBe(2);
    expect(pickDisplay({ ...a("preliminary", "team1"), evidenceGrade: g(2) }).level).toBe(1);
    expect(pickDisplay(a("exploratory_form", "team1")).level).toBe(1);
    expect(pickDisplay({ ...a("recorded_model", "team1", "model"), evidenceGrade: g(3) }).level).toBe(3);
  });
});
