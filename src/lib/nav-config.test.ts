import { describe, expect, it } from "vitest";
import { ALL_NAV_ITEMS, HIDDEN_NAV_ITEMS, MOBILE_NAV_ITEMS, NAV_CATEGORIES, getNavCategory } from "./nav-config";

describe("central navigation contract", () => {
  it("has exactly one Administration destination and keeps it admin-only", () => {
    const admin = NAV_CATEGORIES.flatMap(category =>
      category.items.filter(item => item.to === "/admin").map(item => ({ item, category })));
    expect(admin).toHaveLength(1);
    expect(admin[0]?.category.adminOnly).toBe(true);
    const publicRoutes = NAV_CATEGORIES.filter(category => !category.adminOnly)
      .flatMap(category => category.items.map(item => item.to));
    expect(publicRoutes).not.toContain("/admin");
    expect(getNavCategory("/admin")?.adminOnly).toBe(true);
  });

  it("makes previously orphaned routes and Arena destinations discoverable", () => {
    const paths = NAV_CATEGORIES.flatMap(category => category.items.map(item => item.to));
    for (const route of ["/arena", "/meus-palpites", "/ranking", "/comunidade",
      "/odds-cs2", "/updates", "/notificacoes"]) {
      expect(paths, route).toContain(route);
      // Secondary destinations are grouped in the mobile all-pages menu.
    }
    expect(new Set(paths).size).toBe(paths.length);
    expect(MOBILE_NAV_ITEMS.map(item => item.to)).toContain("/arena");
    expect(MOBILE_NAV_ITEMS.map(item => item.to)).toContain("/painel");
    expect(HIDDEN_NAV_ITEMS).toHaveLength(0);
    expect(ALL_NAV_ITEMS.map(item => item.to)).toEqual(paths);
  });

  it("uses clear Portuguese product labels without changing route permissions", () => {
    expect(NAV_CATEGORIES.map(category => category.label)).toEqual([
      "Bot 7x", "Arena", "Mercado", "Conta", "Admin",
    ]);
    expect(getNavCategory("/bot-winrate")?.items.find(item => item.to === "/bot-winrate")?.label)
      .toBe("Desempenho do bot");
    expect(getNavCategory("/pro-terminal")?.items.find(item => item.to === "/pro-terminal")?.label)
      .toBe("Terminal de mercado");
    expect(getNavCategory("/pro-terminal")?.adminOnly).toBe(true);
    expect(getNavCategory("/odds-cs2")?.adminOnly).not.toBe(true);
  });
});
