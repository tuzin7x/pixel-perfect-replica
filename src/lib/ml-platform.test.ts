import { describe, expect, it } from "vitest";
import { familyPromotionAllowed } from "./ml-platform.server";

const pass = { lgbm: { n: 160, vsReference: { n: 160, mean: -0.03, lo95: -0.05, hi95: -0.01 } } };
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
    expect(familyPromotionAllowed(d, { lgbm: { vsReference: { n: 149, hi95: -0.01 } } }, active)).toBe(false);
    expect(familyPromotionAllowed(d, { lgbm: { vsReference: { n: 200, hi95: 0.001 } } }, active)).toBe(false);
    expect(familyPromotionAllowed({ ...d, to: "retired" }, pass, active)).toBe(false);
  });
  it("rejects a version of another family, an inactive version, or when a champion exists", () => {
    expect(familyPromotionAllowed({ ...d, version: "logreg-20261110-c" }, pass, active)).toBe(false);
    expect(familyPromotionAllowed({ ...d, version: "lgbm-old" }, pass, active)).toBe(false);
    expect(familyPromotionAllowed(d, pass, [...active, { version: "x", family: "logreg", status: "champion" }])).toBe(false);
  });
});
