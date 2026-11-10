/**
 * The Painel's agenda is drawn a few rows at a time ONLY while the document's first page loads
 * (performance v2, 2026-11-10: the first screen, also the server-rendered one, must not be one
 * long task on a phone). After a client navigation (back from a match, another tab of the
 * board) the whole list is in the first commit, as before, so the router restores the scroll
 * position over a complete page.
 */
import { useLayoutEffect, type AnchorHTMLAttributes, type ReactNode } from "react";
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  Link: ({ to, params, hash, children, activeProps: _a, preload: _p, search: _s, ...props }:
    AnchorHTMLAttributes<HTMLAnchorElement> & { to: string; params?: Record<string, string>; hash?: string; children?: ReactNode; activeProps?: unknown; preload?: unknown; search?: unknown }) => (
    <a href={to.replace("$matchId", params?.matchId ?? "") + (hash ? "#" + hash : "")} {...props}>{children}</a>
  ),
}));
vi.mock("@/lib/use-my-arena-picks", () => ({ useMyArenaPickNames: () => new Map<string, string>() }));

import { UpcomingSchedule, type BoardItem } from "./painel-dashboard";
import { endFirstPaintBoot, firstPageLoad, resetFirstPaintBootForTests } from "@/lib/first-paint/holder";
import { FIRST_ROWS, ROW_STEP } from "@/lib/progressive-rows";

const TOTAL = 30;
const START = Date.now() + 6 * 3600_000;
const items: BoardItem[] = Array.from({ length: TOTAL }, (_, i) => {
  const scheduled_at = new Date(START + i * 60_000).toISOString();
  return {
    key: "f" + i, at: Date.parse(scheduled_at), market: false, kind: "fixture" as const,
    match: {
      id: "m" + i, status: "upcoming", scheduled_at, format: "BO3", stage: null,
      team1_id: "a" + i, team2_id: "b" + i, team1_score: null, team2_score: null, winner_team_id: null,
      fetched_at: new Date().toISOString(),
      team1: { name: "Alpha " + i, logo_url: null }, team2: { name: "Beta " + i, logo_url: null },
      tournament: { name: "Liga Teste" },
    } as never,
  };
});

/** Rows in the page at React's first commit (before any timer, effect or transition). */
function Schedule({ host, seen }: { host: HTMLElement; seen: number[] }) {
  useLayoutEffect(() => { seen.push(host.querySelectorAll("li").length); }, [host, seen]);
  return (
    <UpcomingSchedule
      items={items} total={TOTAL} soonKeys={new Set()} tz="America/Sao_Paulo" insights={new Map()} odds={{}}
      analyses={{}} researchLoading={false} researchError={false} filtersActive={false} onClear={() => {}}
      showAll={false} onToggleAll={() => {}} clock={0} myPicks={new Map()} lineOpen={{}}
    />
  );
}
function mount() {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const seen: number[] = [];
  render(<Schedule host={host} seen={seen} />, { container: host });
  return { host, seen };
}

describe("UpcomingSchedule", () => {
  beforeEach(() => { document.body.innerHTML = ""; window.history.replaceState({}, "", "/"); resetFirstPaintBootForTests(); vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("first page load: the first screen's rows, then the rest a step per turn", () => {
    expect(firstPageLoad()).toBe(true);
    const { host, seen } = mount();
    expect(seen).toEqual([FIRST_ROWS]);
    expect(host.querySelectorAll("li")).toHaveLength(FIRST_ROWS);
    act(() => { vi.advanceTimersByTime(0); });
    expect(host.querySelectorAll("li")).toHaveLength(FIRST_ROWS + ROW_STEP);
    for (let i = 0; i < 5; i++) act(() => { vi.advanceTimersByTime(0); });
    expect(host.querySelectorAll("li")).toHaveLength(TOTAL);
    // every fixture ends up in the page, in the board's order
    expect([...host.querySelectorAll("li")].map((li) => /Alpha (\d+)/.exec(li.textContent ?? "")?.[1])).toEqual(items.map((_, i) => String(i)));
  });

  it("after the first page (a client navigation): the whole list in the first commit", () => {
    endFirstPaintBoot();
    expect(firstPageLoad()).toBe(false);
    const { host, seen } = mount();
    expect(seen).toEqual([TOTAL]);
    expect(host.querySelectorAll("li")).toHaveLength(TOTAL);
    act(() => { vi.advanceTimersByTime(0); });
    expect(host.querySelectorAll("li")).toHaveLength(TOTAL);
  });

  it("on a page the tab did not open on: the whole list in the first commit as well", () => {
    window.history.pushState({}, "", "/painel");
    expect(firstPageLoad()).toBe(false);
    expect(mount().seen).toEqual([TOTAL]);
  });
});
