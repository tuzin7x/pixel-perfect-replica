import { describe, expect, it } from "vitest";
import { displayLevel, isMemberTitle } from "./staff";

describe("staff cosmetics", () => {
  it("shows the owner at level 100 and everyone else at their real level", () => {
    expect(displayLevel(7, true)).toBe(100);
    expect(displayLevel(7, false)).toBe(7);
  });
  it("accepts only cosmetic cargos (never admin)", () => {
    expect(isMemberTitle("vip")).toBe(true);
    expect(isMemberTitle("admin")).toBe(false);
    expect(isMemberTitle(null)).toBe(false);
  });
});
