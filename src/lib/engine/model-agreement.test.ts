import { describe, expect, it } from "vitest";
import { modelAgreement, modelLabel } from "./model-agreement";

describe("model agreement", () => {
  it("counts models favouring the picked side and ignores coin flips", () => {
    const a = modelAgreement([
      { version: "elo-series-v1/k24", label: "Elo", p1: 0.64, research: false },
      { version: "glicko-v1/c12-rd350", label: "G", p1: 0.7, research: true },
      { version: "map-v2/x", label: "M", p1: 0.45, research: true },
      { version: "v6/x", label: "V6", p1: 0.5, research: true },
    ], "team1");
    expect(a.total).toBe(3);
    expect(a.agree).toBe(2);
    expect(a.votes[0]!.research).toBe(false);
  });
  it("labels known versions", () => {
    expect(modelLabel("ensemble-v1/elo-glicko-ctx").label).toBe("Ensemble calibrado");
    expect(modelLabel("lgbm_v2-2026").label).toBe("Machine Learning");
  });
  it("flags ML versions (policy p7: only the current revision votes)", async () => {
    const { isMlVersion } = await import("./model-agreement");
    expect(isMlVersion("lgbm-v2-20261109-ab89e37c")).toBe(true);
    expect(isMlVersion("logreg-20261101-x")).toBe(true);
    expect(isMlVersion("ensemble-v1/elo-glicko-ctx")).toBe(false);
    expect(isMlVersion("elo-series-v1/k24")).toBe(false);
  });
});
