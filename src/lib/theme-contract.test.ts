import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/** Regression: an unlayered legacy :root defeats a layered modern :root. */
describe("7x black-neutral theme (owner, 2026-11-23: no purple)", () => {
  it("defines the final global palette in an unlayered :root block", () => {
    const css = readFileSync("src/styles.css", "utf8");
    const marker = css.lastIndexOf("IMPORTANT: root theme tokens must remain UNLAYERED");
    expect(marker).toBeGreaterThan(0);
    const root = css.slice(marker);
    // Vermelho 7x virou a cor principal em 2026-11-26 (commit 7570005b).
    expect(root).toContain("--primary: #e5173f;");
    expect(root).not.toMatch(/#8b5cf6|#a78bfa|#c4b5fd|139 92 246/);
    expect(root).toContain("--background: #08090c;");
    expect(root).toContain("--pick: #f4f4f5;");
    // Red stays only for errors and destructive actions.
    expect(root).toContain("--destructive: #ef4f58;");
    expect(root).not.toMatch(/--primary:\\s*oklch\\([^)]*298\\)/);
  });
  it("keeps the default bot and monitor explanations clear for first-time visitors", () => {
    const painel = readFileSync("src/components/painel-dashboard.tsx", "utf8");
    const fixers = readFileSync("src/features/terminal/components/dashboard-view.tsx", "utf8");
    expect(painel).toContain("Entenda o que o bot está fazendo");
    expect(painel).toContain("Ver WinRate, histórico e rankings detalhados");
    expect(fixers).toContain("Como interpretar esta tela");
    expect(fixers).toContain("Saúde do coletor e métricas técnicas");
  });
});