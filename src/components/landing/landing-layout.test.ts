import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("landing presentation contracts", () => {
  const page = readFileSync("src/routes/index.tsx", "utf8");
  const showcase = readFileSync("src/components/landing/showcase.tsx", "utf8");
  const brand = readFileSync("src/components/brand.tsx", "utf8");
  const auth = readFileSync("src/routes/auth.tsx", "utf8");

  it("has one consistent brand signature across public entry points", () => {
    for (const source of [page, brand, auth]) {
      expect(source).toContain("Inteligência de CS2");
      expect(source).not.toContain("Terminal Pro · CS2");
      expect(source).not.toContain("Pro Terminal · Arena");
    }
  });

  it("keeps only one decorative HeroLogo on the landing and prioritizes mobile stats", () => {
    expect((page.match(/<HeroLogo /g) ?? [])).toHaveLength(1);
    expect(page).toContain("order-first lg:order-last");
    expect(page).toContain("overflow-x-hidden");
  });

  it("uses readable labels, neutral loss chips and does not display zero counters", () => {
    expect(page).not.toMatch(/text-\[(?:10|11)px\]/);
    expect(showcase).not.toMatch(/text-\[(?:10|11)px\]/);
    expect(showcase).toContain(".filter(([, value]) => Number(value) > 0)");
    expect(showcase).toContain("bg-white/5 px-2.5 py-1 font-semibold text-muted-foreground");
    expect(page).not.toContain("ring-cyan-300/40");
  });
});
