/**
 * Painel rows fed by the board (performance v2, 2026-11-10):
 *  - a fixture whose pick is already in the ledger shows it before its dossier arrives, as
 *    the same frozen pick (R18), and a fixture without one keeps the loading text;
 *  - the row is memoised: an answer that does not change its props does not re-render it,
 *    and the board's clock is what refreshes its time-based labels.
 */
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { act, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, params, hash, children, activeProps: _a, preload: _p, search: _s, ...props }:
    AnchorHTMLAttributes<HTMLAnchorElement> & { to: string; params?: Record<string, string>; hash?: string; children?: ReactNode; activeProps?: unknown; preload?: unknown; search?: unknown }) => (
    <a href={to.replace("$matchId", params?.matchId ?? "") + (hash ? "#" + hash : "")} {...props}>{children}</a>
  ),
}));
const arenaHook = vi.fn(() => new Map<string, string>());
vi.mock("@/lib/use-my-arena-picks", () => ({ useMyArenaPickNames: () => arenaHook() }));
const statusSpy = vi.fn();
vi.mock("@/lib/match-status", async (original) => {
  const real = await original<typeof import("@/lib/match-status")>();
  return { ...real, displayMatchStatus: (...a: Parameters<typeof real.displayMatchStatus>) => { statusSpy(); return real.displayMatchStatus(...a); } };
});

import { BoardMatchCard } from "./match-card";
import { recordedInsights } from "@/lib/recorded-insights";
import type { FrozenBotOpinion } from "@/lib/frozen-bot-pick";

// These tests cover the board states of a running bot; the p14 pause has its own tests (publication-state).
vi.mock("@/lib/bot-pause", () => ({ BOT_PICKS_PAUSED: false }));

const kickoff = new Date(Date.now() + 6 * 3600_000).toISOString();
const match = {
  id: "m1", status: "upcoming", scheduled_at: kickoff, format: "BO3", stage: null,
  team1_id: "t1", team2_id: "t2", team1_score: null, team2_score: null, winner_team_id: null,
  fetched_at: new Date().toISOString(),
  team1: { name: "Alpha Esports", logo_url: null }, team2: { name: "Beta Gaming", logo_url: null },
  tournament: { name: "Liga Teste" },
} as never;
const opinion: FrozenBotOpinion = {
  match_id: "m1", team1_id: "t1", team2_id: "t2", picked_team_id: "t2",
  scheduled_at: kickoff, recorded_at: new Date(Date.now() - 3600_000).toISOString(),
  kind: "recorded_model", basis: "model", outcome: "pending", inputs: { probability1: 0.306 },
};

describe("BoardMatchCard", () => {
  it("shows the pick already recorded in the ledger before the dossier arrives", () => {
    const early = recordedInsights([{ id: "m1", team1_id: "t1", team2_id: "t2" }], { m1: opinion }, Date.now()).get("m1");
    const { container } = render(<BoardMatchCard match={match} tz="America/Sao_Paulo" layout="schedule" insight={early} insightLoading />);
    const cell = container.querySelector("[data-pick]")!;
    expect(cell.getAttribute("data-pick")).toBe("selected");
    expect(cell.textContent).toContain("Beta Gaming");
    expect(cell.textContent).toContain("69,4%");
    expect(container.textContent).not.toContain("Analisando histórico");
  });

  it("without a ledger pick the row waits for its dossier, as before", () => {
    const { container } = render(<BoardMatchCard match={match} tz="America/Sao_Paulo" layout="schedule" insightLoading />);
    expect(container.querySelector("[data-pick]")!.getAttribute("data-pick")).toBe("none");
    expect(container.textContent).toContain("Analisando histórico");
  });

  it("reads no subscription of its own and re-renders only when its props or the clock change", () => {
    statusSpy.mockClear();
    const props = { match, tz: "America/Sao_Paulo", layout: "schedule" as const, myPickName: undefined, lineOpen: undefined };
    const { rerender } = render(<BoardMatchCard {...props} clock={0} />);
    expect(arenaHook).not.toHaveBeenCalled();
    const once = statusSpy.mock.calls.length;
    expect(once).toBeGreaterThan(0);
    // the board re-rendered (an odds flush, another fixture's dossier): same props, no work
    act(() => rerender(<BoardMatchCard {...props} clock={0} />));
    act(() => rerender(<BoardMatchCard {...props} clock={0} />));
    expect(statusSpy.mock.calls.length).toBe(once);
    // the 15-s clock, or this row's own data, re-renders it
    act(() => rerender(<BoardMatchCard {...props} clock={1} />));
    expect(statusSpy.mock.calls.length).toBeGreaterThan(once);
    const twice = statusSpy.mock.calls.length;
    act(() => rerender(<BoardMatchCard {...props} clock={1} myPickName="Alpha Esports" />));
    expect(statusSpy.mock.calls.length).toBeGreaterThan(twice);
  });
});
