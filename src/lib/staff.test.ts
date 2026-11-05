import { describe, expect, it } from "vitest";
import { OWNER_MAX_XP, displayLevel, isMemberTitle, ownerMax } from "./staff";
import { UNRANKED } from "@/lib/arena/progression";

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
  it("gives the owner max XP and top rank but keeps wins/losses real", () => {
    const base = { xp: 120, level: 2, rank: UNRANKED, wins: 3, losses: 4 };
    const o = ownerMax(base, true);
    expect(o).toMatchObject({ xp: OWNER_MAX_XP, level: 100, wins: 3, losses: 4 });
    expect(o.rank.id).toBe("global-elite");
    expect(ownerMax(base, false)).toBe(base);
  });
});
