import { describe, expect, it } from "vitest";
import { familyPromotionAllowed, planMlDecision, PROMOTION_ALPHA, PROMOTION_MIN_B, promotionGatePassed } from "./ml-platform.server";

const REV = "r3-2026-11-09";
const gate = { n: 150, look: 150, mean: -0.03, hiAdj: -0.004, alpha: PROMOTION_ALPHA, B: 20_000, rev: REV };
const pass = { lgbm: { n: 160, vsReference: { n: 160, mean: -0.03, lo95: -0.05, hi95: -0.01 }, gate } };
const active = [
  { version: "lgbm-20261110-b", family: "lgbm", status: "challenger", params: { rev: REV } },
  { version: "logreg-20261110-c", family: "logreg", status: "challenger", params: { rev: REV } },
];
const d = { version: "lgbm-20261110-b", family: "lgbm", to: "champion" };

describe("familyPromotionAllowed", () => {
  it("promotes an active challenger of a family whose prospective record passed", () => {
    expect(familyPromotionAllowed(d, pass, active)).toBe(true);
  });
  it("rejects small samples, an interval touching zero, or a non-promotion", () => {
    expect(familyPromotionAllowed(d, { lgbm: { vsReference: { n: 149, hi95: -0.01 }, gate: { look: null } } }, active)).toBe(false);
    expect(familyPromotionAllowed(d, { lgbm: { gate: { ...gate, hiAdj: 0.001 } } }, active)).toBe(false);
    // the plain IC95 is no longer enough: only the corrected, checkpointed bound decides
    expect(familyPromotionAllowed(d, { lgbm: { vsReference: { n: 200, hi95: -0.01 } } }, active)).toBe(false);
    expect(familyPromotionAllowed({ ...d, to: "retired" }, pass, active)).toBe(false);
  });
  it("rejects a version of another family, an inactive version, or when a champion exists", () => {
    expect(familyPromotionAllowed({ ...d, version: "logreg-20261110-c" }, pass, active)).toBe(false);
    expect(familyPromotionAllowed({ ...d, version: "lgbm-old" }, pass, active)).toBe(false);
    expect(familyPromotionAllowed(d, pass, [...active, { version: "x", family: "logreg", status: "champion" }])).toBe(false);
  });
});

import { mlDisplayVersion } from "./ml-platform.server";
describe("mlDisplayVersion", () => {
  it("prefers the champion, else the newest challenger of the pre-registered family, never the best test score", () => {
    const vs = [
      { version: "lgbm-a", family: "lgbm", status: "challenger", created_at: "2026-11-07T00:00:00Z", metrics: { test: { logloss: 0.60 } }, params: { rev: REV } },
      { version: "lgbm-v2-b", family: "lgbm_v2", status: "challenger", created_at: "2026-11-08T00:00:00Z", metrics: { test: { logloss: 0.65 } }, params: { rev: REV } },
      { version: "logreg-c", family: "logreg", status: "challenger", created_at: "2026-11-09T00:00:00Z", params: { rev: REV } },
    ];
    expect(mlDisplayVersion(vs)).toBe("lgbm-v2-b");
    expect(mlDisplayVersion([...vs, { version: "logreg-x", family: "logreg", status: "champion", created_at: "2026-11-01T00:00:00Z" }])).toBe("logreg-x");
    expect(mlDisplayVersion([vs[2]!])).toBeNull();                                  // other family only: ML tier abstains
    expect(mlDisplayVersion([vs[0]!])).toBeNull();                                  // lgbm (v1) is not the display family
  });
});

describe("promotionGatePassed", () => {
  it("accepts only a checkpoint evaluated on exactly its first rows with the corrected alpha", () => {
    expect(promotionGatePassed(gate)).toBe(true);
    expect(promotionGatePassed({ ...gate, look: 200, n: 200 })).toBe(false);
    expect(promotionGatePassed({ ...gate, n: 170 })).toBe(false);
    expect(promotionGatePassed({ ...gate, alpha: 0.025 })).toBe(false);
    // the corrected bound needs >= 20 000 resamples (quant review round 2)
    expect(promotionGatePassed({ ...gate, B: 2000 })).toBe(false);
    expect(promotionGatePassed({ ...gate, B: undefined })).toBe(false);
    expect(PROMOTION_MIN_B).toBe(20_000);
    expect(PROMOTION_ALPHA).toBeCloseTo(0.025 / 12, 12);
  });
});

describe("promotion only by family, only within the current pipeline revision (quant review round 2)", () => {
  it("rejects a family record of another revision, or a target trained under another revision", () => {
    expect(familyPromotionAllowed(d, { lgbm: { gate: { ...gate, rev: "r2-old" } } }, active)).toBe(false);
    expect(familyPromotionAllowed(d, { lgbm: { gate: { ...gate, rev: undefined } } }, active)).toBe(false);
    const oldTarget = active.map((v) => v.version === d.version ? { ...v, params: { rev: "r2-old" } } : v);
    expect(familyPromotionAllowed(d, pass, oldTarget)).toBe(false);
  });
  it("ignores every per-version promotion, even with a passing gate, and never swaps a champion", () => {
    const summary = { "lgbm-20261110-b": { vsReference: { n: 400, mean: -0.05, lo95: -0.08, hi95: -0.02 }, gate } };
    expect(planMlDecision({ version: "lgbm-20261110-b", to: "champion" }, summary, {}, active).action).toBe("ignore");
    const withChamp = [...active, { version: "logreg-old", family: "logreg", status: "champion", params: { rev: REV } }];
    expect(planMlDecision({ version: "lgbm-20261110-b", to: "champion" }, summary, {}, withChamp).action).toBe("ignore");
    expect(planMlDecision(d, {}, pass, withChamp).action).toBe("ignore");
    expect(planMlDecision(d, {}, pass, active).action).toBe("family_champion");
  });
  it("keeps the rollback of a champion significantly worse than the reference", () => {
    const champ = [...active, { version: "logreg-old", family: "logreg", status: "champion", params: { rev: REV } }];
    const worse = { "logreg-old": { vsReference: { n: 120, mean: 0.04, lo95: 0.01, hi95: 0.07 } } };
    expect(planMlDecision({ version: "logreg-old", to: "retired" }, worse, {}, champ).action).toBe("rollback");
    expect(planMlDecision({ version: "logreg-old", to: "retired" }, { "logreg-old": { vsReference: { n: 80, lo95: 0.01 } } }, {}, champ).action).toBe("ignore");
    expect(planMlDecision({ version: "lgbm-20261110-b", to: "retired" }, { "lgbm-20261110-b": worse["logreg-old"] }, {}, champ).action).toBe("ignore");
  });
});
