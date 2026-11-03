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

describe("PickBlock evidence marker", () => {
  it("shows bars (not a verbose badge) next to a green pick", () => {
    const { container } = render(<PickBlock pickName="Aurora Gaming" pickTier="exploratory" pickLabel="Exploratório" pickLevel={1} />);
    expect(screen.getByRole("img", { name: "Baixa evidência · Exploratório" })).toBeTruthy();
    expect(container.textContent).not.toContain("baixa evidência");
    expect(container.querySelector("p.text-pick")?.textContent).toBe("Aurora Gaming");
  });
  it("no pick: neutral text and no bars", () => {
    const { container } = render(<PickBlock pickName={null} pickTier="none" pickLabel="Sem palpite fundamentado" pickLevel={0} />);
    expect(screen.queryByRole("img")).toBeNull();
    expect(container.querySelector(".text-pick")).toBeNull();
  });
});
