import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { EvidenceBars } from "./evidence-bars";
import { PickBlock } from "./pick-card";

const filled = (el: HTMLElement) => el.querySelectorAll('[data-filled="true"]').length;

describe("EvidenceBars", () => {
  it.each([[1, "Baixa evidência"], [2, "Média evidência"], [3, "Alta evidência"]] as const)(
    "level %i fills exactly that many of 3 bars with an accessible label", (level, text) => {
      render(<EvidenceBars level={level} />);
      const el = screen.getByRole("img", { name: text });
      expect(el.querySelectorAll("[data-filled]").length).toBe(3);
      expect(filled(el)).toBe(level);
      expect(el.getAttribute("title")).toBe(text);
    });
  it("level 0 has no filled bars", () => {
    render(<EvidenceBars level={0} />);
    expect(filled(screen.getByRole("img", { name: "Sem evidência" }))).toBe(0);
  });
});

describe("PickBlock neon signal", () => {
  it("shows only neon team and the frozen model WiFi percentage", () => {
    render(<PickBlock pickName={null} pickTier="none" pickLabel="Modelo" pickLevel={0}
      botVisual={{name:"Aurora Gaming",percent:63.2,kind:"frozen",title:"Modelo pré-jogo"}} />);
    const team=screen.getByText("Aurora Gaming");
    expect(team.className).toContain("text-[#39FF88]");
    expect(screen.getByText("63,2%")).toBeTruthy();
    expect(screen.getByLabelText("Estimativa registrada: 63,2 por cento")).toBeTruthy();
    expect(screen.queryByText(/baixa evidência|pré-jogo congelado|fundamentado/i)).toBeNull();
  });
  it("legacy/form opinion has no invented percentage", () => {
    render(<PickBlock pickName="FURIA" pickTier="exploratory" pickLabel="Forma" pickLevel={1} />);
    expect(screen.getByText("FURIA")).toBeTruthy();
    expect(screen.getByLabelText("Sem probabilidade registrada")).toBeTruthy();
    expect(screen.queryByText(/%/)).toBeNull();
  });
  it("no pick: a single neutral dash, no fake team or WiFi percentage", () => {
    const { container } = render(<PickBlock pickName={null} pickTier="none" pickLabel="Sem palpite fundamentado" pickLevel={0} />);
    expect(screen.getByText("—")).toBeTruthy();
    expect(container.querySelector("[data-bot-signal]")).toBeNull();
  });
});
