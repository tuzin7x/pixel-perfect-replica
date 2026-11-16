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
  it("shows the pick recorded in the ledger, not 'Skippar'", async () => {
    ledgerRows = [opinion];
    renderPage();
    await waitFor(() => expect(boxes().some((t) => t.includes("Alpha") && t.includes("74,2%"))).toBe(true));
    expect(boxes().join(" | ")).not.toContain("Skippar");
    expect(boxes().join(" | ")).toContain("acertou");
    expect(ledgerReads).toHaveBeenCalled();
  });

  it("without a recorded pick says so explicitly, never 'Skippar'", async () => {
    ledgerRows = [];
    renderPage();
    await waitFor(() => expect(screen.getAllByText("Sem palpite registrado").length).toBeGreaterThan(0));
    expect(boxes().join(" | ")).not.toContain("Skippar");
  });

  // Shape of the real row 5d44a79f (2026-11-07, published site): the forecast was recorded as
  // The Last Resort 63,1% x DNK 36,9%; the provider then swapped team 1 <-> team 2 and the
  // Modelo tab showed "DNK 63,1%". Here the snapshot's team 1 is Beta (t2), now in slot 2.
  it("Modelo tab keeps each recorded number under its own team after the provider swaps the slots", async () => {
    ledgerRows = [];
    savedForecasts = [{
      id: "forecast", match_id: MATCH_ID, is_pre_match: true, model_version_id: "elo-bo3-chronological-v1",
      created_at: "2026-11-09T04:57:11Z", resolved_at: null,
      team1_win_prob: 0.6311653026761107, team2_win_prob: 0.3688346973238893,
      inputs_snapshot: { team1Id: "t2", team2Id: "t1", fixtureScheduledAt: "2026-11-09T16:00:00Z" },
    }];
    renderPage();
    // Clean view by default (owner, 2026-11-16): the tabs live in the full analysis.
    fireEvent.click(await screen.findByRole("button", { name: /Ver análise completa/ }));
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Modelo" }), { button: 0 });
    const label = await screen.findByText("Previsão pré-jogo registrada");
    const text = (label.parentElement?.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toContain("Alpha36,9%");
    expect(text).toContain("Beta63,1%");
    savedForecasts = [];
  });

  it("opens clean: pick and short summary only; the full analysis (tabs) mounts on demand and closes again", async () => {
    ledgerRows = [];
    const { container } = renderPage();
    expect(await screen.findByRole("button", { name: /Ver análise completa/ })).toBeTruthy();
    expect(container.querySelector("[data-clean-view]")).not.toBeNull();
    expect(screen.queryByRole("tab", { name: "Modelo" })).toBeNull();
    expect(screen.queryByText("Histórico e equipes")).toBeNull();
    const cleanText = (container.textContent ?? "").replace(/\s+/g, " ").length;
    fireEvent.click(screen.getByRole("button", { name: /Ver análise completa/ }));
    expect(await screen.findByRole("tab", { name: "Modelo" })).toBeTruthy();
    expect(screen.getByText("Histórico e equipes")).toBeTruthy();
    const fullText = (container.textContent ?? "").replace(/\s+/g, " ").length;
    expect(cleanText).toBeLessThan(fullText * 0.6);
    fireEvent.click(screen.getByRole("button", { name: /Mostrar só o essencial/ }));
    expect(screen.queryByRole("tab", { name: "Modelo" })).toBeNull();
  });
});
