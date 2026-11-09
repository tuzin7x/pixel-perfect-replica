import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import * as Row from "./match-row";
import { MatchRowView, ScheduleRowView } from "./match-row";
import { RedFlagChips } from "./red-flag-chips";
import type { PickOddsView } from "@/lib/board-view";

/**
 * Designer v1 (rubric item 8): at most 4 chips per match card, counted on the worst case with
 * every seal present (status, format, red flags, odds window, market EV, model EV, liquidity,
 * line move, teams without logo). A chip = an element with a rounded background or border that
 * holds short text and no other chip inside it, the same rule the rubric's Playwright probe uses
 * (it also skips text above 12,5 px and anything >= 44 px tall). The pick cell (`data-pick`) is the
 * card's main content, not a chip.
 */
function chipsOf(root: HTMLElement): string[] {
  const isChip = (el: Element) => {
    const cls = el.getAttribute("class") ?? "";
    if (!/\brounded/.test(cls) || !/(\bbg-|\bborder\b|\bborder-)/.test(cls)) return false;
    if (/\bmin-h-11\b|\bh-11\b|\bsize-11\b/.test(cls)) return false; // 44 px targets are buttons, not chips
    if (/\btext-(sm|base|lg|xl|2xl)\b/.test(cls)) return false; // >= 14 px text (score box), as the probe's > 12,5 px rule
    if (el.closest("[data-pick]")) return false;
    const t = (el.textContent ?? "").trim();
    return t.length > 0;
  };
  const all = [...root.querySelectorAll("*")].filter(isChip);
  return all.filter((el) => !all.some((o) => o !== el && el.contains(o))).map((el) => (el.textContent ?? "").trim());
}

// Every optional number present (the worst case for chip count).
const value: PickOddsView = {
  odd: 1.85, inWindow: true, ev: 0.031, evNet: 0.012, minOdds: 1.66, minOddsNet: 1.7, guard: null,
  marketEv: -0.023, askUsd: 66, lineMove: 0.015, lineSince: "2026-11-08T12:00:00Z",
} as PickOddsView;
const flags = (
  <RedFlagChips flags={[
    { id: "a", label: "Elenco incompleto · Alpha", long: "x" },
    { id: "b", label: "Dois elencos · Beta", long: "y" },
    { id: "c", label: "Fase decisiva", long: "z" },
  ]} />
);
const common = {
  tournament: "European Pro League Season 10 2026",
  stage: "Group C",
  format: "BO3",
  team1: { name: "Alpha Esports", logo: null },
  team2: { name: "Beta Gaming", logo: null },
  pickName: "Alpha Esports",
  botVisual: { name: "Alpha Esports", percent: 66.1, kind: "validated" as const, title: "Palpite pré-jogo" },
  pickTier: "model" as const,
  pickLabel: "Palpite qualificado",
  pickLevel: 2 as const,
  pickPending: null,
  modelPct: "66,1%",
  odds: [{ name: "Alpha Esports", odd: "1,85", picked: true }, { name: "Beta Gaming", odd: "2,05", picked: false }],
  oddsLabel: "Sem mercado",
  oddsNote: { short: "azarão no mercado", long: "O palpite é o azarão do mercado." },
  overlay: <a href="/partidas/x">Ver análise</a>,
  action: <a href="/partidas/x#arena" className="inline-flex h-11 items-center rounded-lg bg-primary/15 px-3 sm:h-8">Palpitar</a>,
  valueBadge: value,
  flags,
};

// Status labels as match-card passes them (text in the metadata line since designer v1).
const StatusText = (Row as Record<string, unknown>).StatusText as typeof Row.StatusText;
const statusBadges = () => <><StatusText tone="info">REAGENDADA</StatusText><StatusText tone="warning">EM VERIFICAÇÃO</StatusText></>;

describe("match card chips (designer v1, at most 4 at 360 px)", () => {
  it("schedule row (Painel agenda): worst case has at most 4 chips", () => {
    const { container } = render(<ScheduleRowView {...common} time="16:00" timer={<span>T-00:52</span>} />);
    const chips = chipsOf(container);
    expect(chips.length, chips.join(" | ")).toBeLessThanOrEqual(4);
  });
  it("status labels (REAGENDADA, EM VERIFICAÇÃO) are text, not chips", () => {
    const { container } = render(<ScheduleRowView {...common} badges={statusBadges()} time="16:00" />);
    const chips = chipsOf(container);
    expect(chips.some((c) => /REAGENDADA|VERIFICAÇÃO/.test(c)), chips.join(" | ")).toBe(false);
    expect(chips.length, chips.join(" | ")).toBeLessThanOrEqual(4);
  });
  it("live row: worst case has at most 4 chips", () => {
    const { container } = render(<MatchRowView {...common} score="1 – 0" when="09/11 16:00" live />);
    const chips = chipsOf(container);
    expect(chips.length, chips.join(" | ")).toBeLessThanOrEqual(4);
  });
  it("nothing disappears: status, format, window, both EVs, liquidity and line are still on the card", () => {
    const { container } = render(<ScheduleRowView {...common} badges={statusBadges()} time="16:00" />);
    const text = container.textContent ?? "";
    for (const s of ["REAGENDADA", "EM VERIFICAÇÃO", "BO3", "odd 1,60–2,20", "EV de mercado −2,3% (líquido da taxa)",
      "modelo, não validado (β=0): EV +3,1% bruto", "liquidez US$ 66 no ask", "linha +1,5 pp desde a abertura", "Elenco incompleto · Alpha"])
      expect(text).toContain(s);
  });
});

describe("card hierarchy (designer v1, rubric item 7)", () => {
  it("pick team and % are 16px/800; kickoff time is 14px/600", () => {
    const { container } = render(<ScheduleRowView {...common} time="16:00" />);
    const name = container.querySelector('[data-bot-signal] span span[title="Alpha Esports"]');
    expect(name?.className).toMatch(/\btext-base\b/);
    expect(name?.className).toMatch(/\bfont-extrabold\b/);
    const pct = container.querySelector('[aria-label^="Estimativa registrada"]');
    expect(pct?.className).toMatch(/\btext-base\b/);
    expect(pct?.className).toMatch(/\bfont-extrabold\b/);
    const time = [...container.querySelectorAll("span")].find((s) => s.textContent === "16:00");
    expect(time?.className).toMatch(/\btext-sm\b/);
    expect(time?.className).toMatch(/\bfont-semibold\b/);
    expect(time?.className).not.toMatch(/\btext-base\b|\bfont-bold\b/);
  });
});
