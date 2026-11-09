import { describe, expect, it } from "vitest";
import { familyPromotionAllowed, PROMOTION_ALPHA, promotionGatePassed } from "./ml-platform.server";

const gate = { n: 150, look: 150, mean: -0.03, hiAdj: -0.004, alpha: PROMOTION_ALPHA };
const pass = { lgbm: { n: 160, vsReference: { n: 160, mean: -0.03, lo95: -0.05, hi95: -0.01 }, gate } };
const active = [
  { version: "lgbm-20261110-b", family: "lgbm", status: "challenger" },
  { version: "logreg-20261110-c", family: "logreg", status: "challenger" },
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
      { version: "lgbm-a", family: "lgbm", status: "challenger", created_at: "2026-11-07T00:00:00Z", metrics: { test: { logloss: 0.60 } } },
      { version: "lgbm-v2-b", family: "lgbm_v2", status: "challenger", created_at: "2026-11-08T00:00:00Z", metrics: { test: { logloss: 0.65 } } },
      { version: "logreg-c", family: "logreg", status: "challenger", created_at: "2026-11-09T00:00:00Z" },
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
    expect(PROMOTION_ALPHA).toBeCloseTo(0.025 / 12, 12);
  });
});
