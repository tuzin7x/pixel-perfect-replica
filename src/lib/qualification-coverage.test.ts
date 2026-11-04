import { describe, expect, it } from "vitest";
import { qualificationCoverage, qualificationReason } from "./qualification-coverage";
import type { PregameInsight } from "./engine/pregame";
import type { TransparentAssessment } from "./engine/transparent-assessment";

const assessment = (patch: Partial<TransparentAssessment> = {}): TransparentAssessment => ({
  kind: "recorded_model", probability1: .68, probability2: .32, evidenceCount: 3,
  confidence: "moderada", summary: "",
  botViews: [{ mode: "ai", side: "team1", basis: "model", label: "7x", evidence: [] }],
  evidenceGrade: { level: 2, label: "Média evidência", reasons: [] },
  validatedModel: true, ...patch,
});
const insight = (a: TransparentAssessment) => ({ assessment: a } as PregameInsight);

describe("qualification coverage audit", () => {
  it("counts only genuinely validated official picks", () => {
    const items = [
      insight(assessment()), null,
      insight(assessment({ kind: "exploratory_form" })),
      insight(assessment({ validatedModel: false })),
      insight(assessment({ evidenceGrade: { level: 1, label: "Baixa evidência", reasons: [] } })),
      insight(assessment({ probability1: .54, probability2: .46 })),
      insight(assessment({ botViews: [{ mode: "ai", side: null, basis: "model", label: "7x", evidence: [] }] })),
    ];
    expect(qualificationCoverage(items)).toEqual({
      total: 7, qualified: 1, skipped: 6, coverage: 1 / 7,
      reasons: {
        qualified: 1, missing_analysis: 1, missing_recorded_model: 1,
        model_not_validated: 1, insufficient_evidence: 1,
        low_probability: 1, no_model_selection: 1,
      },
    });
  });
  it("handles an empty board without NaN", () => {
    expect(qualificationCoverage([]).coverage).toBe(0);
    expect(qualificationReason(undefined)).toBe("missing_analysis");
  });
});
