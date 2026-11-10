import type { ReactNode, AnchorHTMLAttributes } from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    params,
    children,
    ...props
  }: AnchorHTMLAttributes<HTMLAnchorElement> & {
    to: string;
    params?: { matchId: string };
    children: ReactNode;
  }) => (
    <a href={to.replace("$matchId", params?.matchId ?? "")} {...props}>
      {children}
    </a>
  ),
}));

import { HighlightsCard, type PickHighlight } from "./painel-overview";

const items: PickHighlight[] = [
  {
    matchId: "game-1",
    when: "08:30",
    pick: "Copenhagen Wolves International Academy",
    opponent: "Passion Academy Esports International",
    percent: 80.4,
    kind: "ml",
    tournament: "United21 Season 58 2026",
  },
  {
    matchId: "game-2",
    when: "13:00",
    pick: "QUAZAR",
    opponent: "Revise",
    percent: 78,
    kind: "moderate",
    tournament: "Exort Fiesta Season 3",
  },
  {
    matchId: "game-3",
    when: "15:00",
    pick: "Another Team",
    opponent: "The Last Resort",
    percent: null,
    kind: "validated",
    tournament: null,
  },
];

describe("Palpites em destaque layout", () => {
  it("keeps time, teams and tournament left-aligned and centers only the qualified badge", () => {
    const { container } = render(<HighlightsCard items={items} />);
    const matchup = screen.getByTitle(items[0]!.pick + " vs " + items[0]!.opponent);
    expect(matchup.className).toContain("truncate");
    expect(matchup.parentElement?.className).toContain("text-left");
    expect(matchup.textContent).toContain(" vs ");
    expect(screen.getByTitle(items[0]!.tournament!)).toBeTruthy();

    const row = container.querySelector('a[href="/partidas/game-1"]');
    expect(row?.className).toContain("grid-cols-[4.2rem_minmax(0,1fr)_6.25rem_3.5rem]");
    const badges = container.querySelectorAll('[data-highlight-pick="qualified"]');
    expect(badges).toHaveLength(3);
    for (const badge of badges) {
      expect(badge.className).toContain("justify-center");
      expect(badge.previousElementSibling?.className).toContain("text-left");
      expect(badge.nextElementSibling?.className).toContain("text-right");
    }
  });

  it("keeps all qualified model kinds green and probabilities aligned", () => {
    const { container } = render(<HighlightsCard items={items} />);
    const chips = container.querySelectorAll('[data-highlight-pick="qualified"]');
    expect(chips.length).toBe(3);
    for (const chip of chips) {
      const badge = chip.querySelector("span");
      expect(badge?.className).toContain("bg-[#39FF88]/[0.09]");
      expect(badge?.className).toContain("text-[#74FFB0]");
      expect(badge?.className).not.toMatch(/fuchsia|purple|cyan|amber/);
      const percent = chip.nextElementSibling as HTMLElement;
      expect(percent.className).toContain("text-right");
      expect(percent.className).toContain("tabular-nums");
    }
    expect(screen.getByText("80,4%")).toBeTruthy();
    expect(screen.getByText("78%")).toBeTruthy();
    expect(screen.getByTitle("Sem probabilidade registrada").textContent).toBe("—");
  });

  it("renders the empty state without a fake pick", () => {
    render(<HighlightsCard items={[]} />);
    expect(screen.getByText("Nenhum palpite forte nas próximas horas.")).toBeTruthy();
    expect(screen.queryByText("Qualificado")).toBeNull();
  });
  it("shows the picked side's odd; the value reading is the shared ValueBadge, never an ad-hoc % × odd", () => {
    const value = { odd: 1.1, inWindow: false, marketEv: null, ev: -0.18, evNet: -0.19, minOdds: 1.37, minOddsNet: 1.4, guard: "spread" as const,
      askUsd: 36, lineMove: null, lineSince: null };
    render(<HighlightsCard items={[{ ...items[0]!, matchId: "o1", percent: 74.6, odd: 1.08 }, { ...items[0]!, matchId: "o2", percent: 75, odd: 1.08, value },
      { ...items[0]!, matchId: "o3", percent: 60, odd: null }]} />);
    // Without a value reading (e.g. ML pick not recorded yet): the odd alone, no EV, no "sem valor".
    expect(screen.getByText("@1,08")).toBeTruthy();
    expect(screen.queryByText(/sem valor/)).toBeNull();
    // With it: the same chips as the Painel card (Grêmio x Zetta: "spread largo", not "sem valor").
    expect(screen.getByText("@1,10")).toBeTruthy();
    expect(screen.getByText("spread largo")).toBeTruthy();
    expect(screen.getByText(/liquidez US\$ 36 no ask/)).toBeTruthy();
    expect(screen.getByText("sem odd")).toBeTruthy();
  });
  it("keeps the value line at one fixed height with or without a quote (no layout shift when odds arrive)", () => {
    const value = { odd: 1.9, inWindow: true, marketEv: -0.02, ev: 0.05, evNet: 0.04, minOdds: 1.7, minOddsNet: 1.72, guard: null,
      askUsd: 80, lineMove: 0.01, lineSince: "2026-11-08T12:00:00Z" };
    const { container } = render(<HighlightsCard items={[{ ...items[0]!, matchId: "s1" }, { ...items[0]!, matchId: "s2", value }]} />);
    const slot = container.querySelector('a[href="/partidas/s1"] [data-value-slot]')!;
    const badge = container.querySelector('a[href="/partidas/s2"] [data-value-badge]')!;
    expect(container.querySelector('a[href="/partidas/s2"] [data-value-slot]')).toBeNull();
    // Same fixed height class on the empty slot and on the badge; the badge never wraps on phones.
    expect(slot.className).toContain("h-6");
    expect(badge.className).toContain("h-6");
    expect(badge.className).toContain("flex-nowrap");
    expect(badge.className).toContain("overflow-hidden");
    // Phones show only the main chip; the others come back at the @md container width.
    const chips = [...badge.querySelectorAll("[data-chip]")];
    expect(chips).toHaveLength(3);
    expect(chips[0]!.className).not.toContain("hidden");
    expect(chips[0]!.className).toContain("truncate");
    for (const c of chips.slice(1)) expect(c.className).toContain("hidden @md:inline");
  });
  it("shows the day for a pick that is not today (amanhã / dd/mm) in the widened time column", () => {
    render(<HighlightsCard items={[{ ...items[0]!, matchId: "t1", when: "amanhã 13:00" }, { ...items[1]!, matchId: "t2", when: "11/11 00:15" }]} />);
    expect(screen.getByText("amanhã 13:00").className).toContain("tabular-nums");
    expect(screen.getByText("11/11 00:15")).toBeTruthy();
  });
});

describe("HighlightsCard empty states", () => {
  it("never reads a failed or loading dossier as 'no strong pick'", () => {
    const { rerender } = render(<HighlightsCard items={[]} state="error" />);
    expect(screen.getByText(/não significa que não haja palpite forte/)).toBeTruthy();
    expect(screen.queryByText("Nenhum palpite forte nas próximas horas.")).toBeNull();
    rerender(<HighlightsCard items={[]} state="loading" />);
    expect(screen.getByText("Carregando palpites…")).toBeTruthy();
    rerender(<HighlightsCard items={[]} />);
    expect(screen.getByText("Nenhum palpite forte nas próximas horas.")).toBeTruthy();
  });
});
