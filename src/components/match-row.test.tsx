import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ScheduleRowView } from "./match-row";

const left = "Copenhagen Wolves International Academy";
const right = "The Last Resort Esports International";

function schedule(overrides: Record<string, unknown> = {}) {
  const props = {
    tournament: "European Pro League Season 10 2026",
    stage: "Group C",
    format: "BO3",
    team1: { name: left, logo: null },
    team2: { name: right, logo: null },
    time: "06:00",
    timer: <span>T-07:44:00</span>,
    pickName: null,
    botVisual: { name: "Copenhagen Wolves", percent: 66.5, kind: "validated", title: "Palpite pré-jogo" },
    pickTier: "model",
    pickLabel: "Palpite qualificado",
    pickLevel: 2,
    pickPending: null,
    modelPct: null,
    odds: [
      { name: left, odd: "1,72", picked: true },
      { name: right, odd: "2,94", picked: false },
    ],
    oddsLabel: "Sem mercado",
    overlay: <a href="/partidas/test" aria-label="Ver detalhes" />,
    action: <button type="button">Palpitar</button>,
    ...overrides,
  };
  return render(<ScheduleRowView {...(props as Parameters<typeof ScheduleRowView>[0])} />);
}

describe("ScheduleRowView responsive layout", () => {
  it("keeps long team names in two equal truncating slots with a centered versus", () => {
    const { container } = schedule();
    const teams = [left, right].map((name) => screen.getAllByTitle(name).find((el) => el.className.includes("flex-1")));
    expect(teams).toHaveLength(2);
    for (const team of teams) {
      expect(team).toBeDefined();
      expect(team!.className).toContain("truncate");
      expect(team!.className).toContain("min-w-0");
      expect(team!.getAttribute("title")).toBe(team!.textContent);
    }
    const fixtureGrid = container.querySelector('[class*="1.25rem"]');
    expect(fixtureGrid).not.toBeNull();
    expect(screen.getByText("vs")).not.toBeNull();
  });

  it("keeps model probability, odds and virtual-pick action in bounded columns", () => {
    const { container } = schedule();
    expect(container.querySelector('[data-bot-signal="validated"]')).not.toBeNull();
    expect(screen.getByLabelText(/Estimativa registrada:/).textContent).toContain("66,5%");
    expect(screen.getByRole("button", { name: "Palpitar" })).not.toBeNull();
    expect(container.querySelector('[class*="@4xl:grid-cols-"]')).not.toBeNull();
    expect(container.querySelector('[class*="grid-cols-"][class*="_3rem"]')).not.toBeNull();
  });


  it.each(["ml", "consensus", "moderate", "validated", "frozen"] as const)(
    "renders %s pregame picks with the same green background",
    (kind) => {
      const { container } = schedule({
        botVisual: { name: "Copenhagen Wolves", percent: 66.5, kind, title: "Palpite pré-jogo" },
      });
      const chip = container.querySelector('[data-pick="selected"]');
      expect(chip).not.toBeNull();
      expect(chip!.getAttribute("data-pick-tone")).toBe("green");
      expect(chip!.className).toContain("bg-[#39FF88]/[0.08]");
      expect(chip!.className).toContain("border-[#39FF88]/35");
      expect(chip!.className).not.toMatch(/fuchsia|cyan|amber|purple/);
    },
  );

  it("keeps abstentions neutral, not green", () => {
    const { container } = schedule({ botVisual: null, pickName: null });
    const chip = container.querySelector('[data-pick="none"]');
    expect(chip?.getAttribute("data-pick-tone")).toBe("neutral");
    expect(chip?.className).not.toContain("bg-[#39FF88]");
  });

  it("shows an honest abstention when there is no selected pick", () => {
    const { container } = schedule({ botVisual: null, pickName: null, odds: null });
    expect(screen.getByText("Skippar")).not.toBeNull();
    expect(screen.getByText("Sem mercado")).not.toBeNull();
    expect(container.querySelector('[data-pick="none"]')).not.toBeNull();
  });
});
