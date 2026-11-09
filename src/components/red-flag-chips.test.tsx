import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RedFlagChips } from "./red-flag-chips";

const flags = [
  { id: "roster_short:a", label: "Elenco incompleto · Alpha", long: "Bandeira vermelha: Elenco incompleto (Alpha). Só alerta; não muda o palpite." },
  { id: "lineup_churn:b", label: "Troca de lineup · Beta", long: "Bandeira vermelha: Troca de lineup (Beta). Só alerta; não muda o palpite." },
  { id: "decisive_stage", label: "Fase decisiva", long: "Bandeira vermelha: Fase decisiva. Só alerta; não muda o palpite." },
];

describe("RedFlagChips", () => {
  it("groups every flag in one warning chip: first label + '+N', all flags for screen readers", () => {
    const { container } = render(<RedFlagChips flags={flags} />);
    const chips = container.querySelectorAll("[data-red-flags] > span");
    expect(chips).toHaveLength(1);
    const chip = chips[0] as HTMLElement;
    expect(chip.className).toContain("text-warning");
    expect(chip.className).not.toContain("destructive");
    expect(screen.getByText("Elenco incompleto · Alpha")).toBeTruthy();
    expect(screen.getByText("+2")).toBeTruthy();
    expect(screen.queryByText("Troca de lineup · Beta")).toBeNull();
    const sr = chip.querySelector(".sr-only")!.textContent!;
    expect(sr).toContain("3 bandeiras vermelhas");
    for (const f of flags) {
      expect(sr).toContain(f.label);
      expect(chip.title).toContain(f.long);
    }
  });

  it("shows a single flag without a counter and nothing when there is no flag", () => {
    const { container, rerender } = render(<RedFlagChips flags={flags.slice(2)} />);
    expect(screen.getByText("Fase decisiva")).toBeTruthy();
    expect(container.textContent).not.toMatch(/\+\d/);
    rerender(<RedFlagChips flags={[]} />);
    expect(container.querySelector("[data-red-flags]")).toBeNull();
  });
});
