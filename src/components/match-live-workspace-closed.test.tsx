import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

// Ledger row of the real fixture 1b4bd1c3-... (2026-11-09, bug hunt): basis ensemble,
// outcome won, inputs.probability1 0.742058, picked team1; the page showed "7X BOT Skippar".
const MATCH_ID = "1b4bd1c3-7602-4950-a791-4c99ee70967e";
let ledgerRows: unknown[] = [];
let savedForecasts: unknown[] = [];
const ledgerReads = vi.fn();

vi.mock("@/integrations/supabase/client", () => {
  const chain = (table: string) => {
    const q: any = {
      select: () => q, eq: () => q, in: () => q, order: () => q, gte: () => q, lt: () => q, or: () => q, neq: () => q,
      limit: async () => {
        if (table === "pregame_opinions") { ledgerReads(); return { data: ledgerRows, error: null }; }
        return { data: [], error: null };
      },
      then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok),
    };
    return q;
  };
  return { supabase: { from: chain, auth: { getSession: async () => ({ data: { session: null } }) } } };
});
vi.mock("@tanstack/react-start", async (orig) => ({ ...(await orig<object>()), useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/pregame-insights.functions", () => ({
  getPregameInsights: vi.fn(async () => ({ insights: {} })), getMatchNews: vi.fn(async () => null),
}));
vi.mock("@/lib/match-elo.functions", () => ({ getMatchElo: vi.fn(async () => null) }));
vi.mock("@/lib/match-context.functions", () => ({ getPandascoreMatchContext: vi.fn(async () => null) }));
vi.mock("@/lib/streams.functions", () => ({ getOfficialMatchStreams: vi.fn(async () => ({ streams: [] })) }));
vi.mock("@/lib/queries", async (orig) => {
  const empty = (key: string) => ({ queryKey: [key], queryFn: async () => [] });
  return {
    ...(await orig<object>()),
    matchMapsQuery: () => empty("maps"), recentFinishedMatchesQuery: empty("recent"),
    teamStatisticsQuery: () => empty("stats"),
    predictionsQuery: { queryKey: ["preds"], queryFn: async () => savedForecasts },
    currentUserQuery: { queryKey: ["me"], queryFn: async () => ({ isAdmin: false }) },
  };
});
vi.mock("@/lib/polymarket/use-live-odds", () => ({
  usePolymarketLiveQuotes: () => ({ query: { data: undefined, isPending: false, isError: false }, stream: "off", feedAt: null }),
}));
vi.mock("@/lib/use-line-openings", () => ({ useLineOpenings: () => ({}) }));
vi.mock("@/lib/use-favorites", () => ({ useMatchFavorites: () => ({ settings: { favoriteMatchIds: [], favoriteTeamIds: [] }, isPending: false, toggleMatch: () => undefined, toggleTeam: () => undefined }) }));
vi.mock("@/components/map-outlook-panel", () => ({ MapOutlookPanel: () => null }));
vi.mock("@/components/why-pick-panel", () => ({ WhyPickPanel: () => null }));
vi.mock("@/components/cito-test-panel", () => ({ CitoTestPanel: () => null }));
vi.mock("@/components/market-analysis-panel", () => ({ MarketAnalysisPanel: () => null }));
vi.mock("@/components/polymarket-odds", () => ({ PolymarketMatchOddsView: () => null }));

import { MatchLiveWorkspace } from "./match-live-workspace";

// jsdom has no ResizeObserver (used by the stream player width).
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const match = {
  id: MATCH_ID, status: "finished", scheduled_at: "2026-11-09T16:06:15Z", fetched_at: "2026-11-09T18:00:00Z",
  team1_id: "t1", team2_id: "t2", team1_score: 2, team2_score: 0, winner_team_id: "t1", format: "BO3",
  team1: { name: "Alpha", logo_url: null }, team2: { name: "Beta", logo_url: null },
  tournament: { name: "Test Cup" }, source_id: "pandascore", source_url: null, is_lan: null,
} as any;
const opinion = {
  match_id: MATCH_ID, team1_id: "t1", team2_id: "t2", picked_team_id: "t1",
  scheduled_at: "2026-11-09T16:00:00Z", recorded_at: "2026-11-09T04:57:11Z",
  kind: "recorded_model", basis: "ensemble", outcome: "won", probability1: 0.742058, consensusP1: null,
};

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MatchLiveWorkspace match={match} tz="UTC" /></QueryClientProvider>);
}
const boxes = () => Array.from(document.querySelectorAll("[data-bot-pick-box]")).map((b) => (b.textContent ?? "").replace(/\s+/g, " "));

describe("match page of a finished fixture", () => {
  // Owner 2026-11-23: no picks on the match page, recorded or not (the ledger itself is untouched).
  it("shows no pick box, with or without a recorded pick", async () => {
    for (const rows of [[opinion], []]) {
      ledgerRows = rows;
      const { unmount } = renderPage();
      expect(await screen.findByRole("button", { name: /Ver análise completa/ })).toBeTruthy();
      expect(boxes()).toEqual([]);
      expect(document.body.textContent).not.toContain("Sem palpite registrado");
      unmount();
    }
  });

  it("opens clean: short summary only; the full analysis (tabs, no Modelo tab) mounts on demand and closes again", async () => {
    ledgerRows = [];
    const { container } = renderPage();
    expect(await screen.findByRole("button", { name: /Ver análise completa/ })).toBeTruthy();
    expect(container.querySelector("[data-clean-view]")).not.toBeNull();
    expect(screen.queryByRole("tab", { name: "Mapas" })).toBeNull();
    expect(screen.queryByText("Histórico e equipes")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Ver análise completa/ }));
    expect(await screen.findByRole("tab", { name: "Mapas" })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Modelo" })).toBeNull();
    expect(screen.getByText("Histórico e equipes")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Mostrar só o essencial/ }));
    expect(screen.queryByRole("tab", { name: "Mapas" })).toBeNull();
  });
});
