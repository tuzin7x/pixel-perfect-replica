import { describe, expect, it } from "vitest";
import { agreementGate } from "./agreement-gate";

describe("agreement gate", () => {
  it("keeps an Elo pick when the ensemble agrees", () => {
    expect(agreementGate("team1", "model", 0.62).keep).toBe(true);
    expect(agreementGate("team2", "consensus", 0.3).keep).toBe(true);
  });
  it("drops an Elo pick the ensemble does not back", () => {
    const d = agreementGate("team1", "moderate", 0.52);
    expect(d.keep).toBe(false);
    expect(d.reason).toContain("52,0%");
  });
  it("never touches ML picks or fixtures without an ensemble forecast", () => {
    expect(agreementGate("team1", "ml", 0.2).keep).toBe(true);
    expect(agreementGate("team1", "model", null).keep).toBe(true);
    expect(agreementGate(null, "model", 0.9).keep).toBe(true);
  });
});

import { mlFamily } from "../model-quality.functions";
describe("ml family grouping", () => {
  it("groups ML versions by family", () => {
    expect(mlFamily("lgbm-v2-20261106-0962b32f")).toBe("lgbm-v2");
    expect(mlFamily("lgbm-20261105-1bb782a5")).toBe("lgbm");
    expect(mlFamily("logreg-v2-20261105-e5e41ed2")).toBe("logreg-v2");
    expect(mlFamily("elo-series-v1/k24")).toBeNull();
  });
});
