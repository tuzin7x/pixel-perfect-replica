import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import type { ConditionLink } from "@/lib/terminal-market-links";
import { terminalKeys } from "@/lib/pro-terminal-view";
import { MatchAnalysisView } from "./match-analysis-view";
import type { MarketEvidencePanel } from "./market-evidence-panel";
import type { TimelineMap, TimelineTrade } from "./match-timeline-data";

type EvidenceProps = ComponentProps<typeof MarketEvidencePanel>;
const condition = `0x${"a".repeat(64)}`;
const fixtures = vi.hoisted(() => ({
  links: [] as ConditionLink[],
  maps: [] as TimelineMap[],
  trades: [] as TimelineTrade[],
  readDetail: vi.fn(),
  readTrades: vi.fn(),
  readAlerts: vi.fn(),
  readMaps: vi.fn(),
  markerTrades: [] as NonNullable<EvidenceProps["markerTrades"]>,
  report: null as Parameters<EvidenceProps["onVerifiedMarket"]>[0],
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/pro-terminal.functions", () => ({
  readTerminalMatchAnalysisDetail: vi.fn(async ({ data }: { data: { matchId: string } }) =>
    JSON.stringify(await fixtures.readDetail({}, data.matchId))),
  readTerminalMatchAnalysisTrades: vi.fn(async ({ data }: { data: { conditionIds: string[] } }) => {
    const rows = await Promise.all(data.conditionIds.map((id) => fixtures.readTrades({}, id, 200)));
    return JSON.stringify(rows.flat().sort(
      (a: { timestamp: string }, b: { timestamp: string }) =>
        Date.parse(b.timestamp) - Date.parse(a.timestamp),
    ));
  }),
  readTerminalMatchAnalysisAnomalies: vi.fn(async ({ data }: {
    data: { matchId: string; conditionIds: string[] };
  }) => JSON.stringify(await fixtures.readAlerts({}, data.matchId, undefined, data.conditionIds))),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/pro-terminal-readers", () => ({
  readMatchDetail: fixtures.readDetail,
  readMatchTrades: fixtures.readTrades,
  readMatchAnomalies: fixtures.readAlerts,
}));
vi.mock("@/lib/use-terminal-preferences", () => ({
  useTerminalPreferences: () => ({ polling: false, timezone: "UTC" }),
}));
vi.mock("@/lib/queries", () => ({
  matchMapsQuery: (id: string) => ({ queryKey: ["match_maps", id], queryFn: fixtures.readMaps }),
}));
vi.mock("./market-evidence-panel", () => ({
  MarketEvidencePanel: ({ onVerifiedMarket, markerTrades = [] }: EvidenceProps) => {
    fixtures.markerTrades = markerTrades;
    return <button onClick={() => onVerifiedMarket(fixtures.report)}>Consultar evidências</button>;
  },
}));
vi.mock("./wallet-network-panel", () => ({ WalletNetworkPanel: () => null }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const view = (matchId: string) => (
    <QueryClientProvider client={client}>
      <MatchAnalysisView matchId={matchId} />
    </QueryClientProvider>
  );
  return { ...render(view("match-a")), client, view };
}
const timeline = () => within(screen.getByRole("region", { name: "Linha do tempo da partida" }));
beforeEach(() => {
  vi.clearAllMocks();
  const base = Date.now() - 60_000;
  const at = (offset: number) => new Date(base + offset).toISOString();
  fixtures.links = [];
  fixtures.markerTrades = [];
  fixtures.maps = [
    {
      id: "map-a",
      match_id: "match-a",
      confirmed: true,
      fetched_at: at(5_000),
      map: { display_name: "Mirage" },
      team1_score: null,
      team2_score: null,
    },
  ];
  fixtures.trades = [
    {
      id: "trade-a",
      condition_id: condition,
      timestamp: at(12_000),
      received_at: at(13_000),
      created_at: at(14_000),
      side: "BUY",
      outcome: "Equipe A",
      value_usd: 25,
    },
  ];
  fixtures.report = {
    conditionId: condition,
    marketUrl: "https://polymarket.com/event/cs2-alpha-beta",
    asOf: at(30_000),
    history: [{ at: at(10_000), midpoint1: 0.62, midpoint2: 0.38, tradeable: true }],
  };
  fixtures.readDetail.mockImplementation(async (_db: unknown, matchId: string) => ({
    match: {
      id: matchId,
      status: "upcoming",
      scheduled_at: at(3_600_000),
      format: "BO3",
      team1_name: matchId === "match-a" ? "Equipe A" : "Equipe C",
      team2_name: "Equipe B",
    },
    marketLinks: fixtures.links.filter((link) => link.match_id === matchId),
    anomalyScore: null,
  }));
  fixtures.readTrades.mockImplementation(async () => fixtures.trades);
  fixtures.readMaps.mockImplementation(async () => fixtures.maps);
  fixtures.readAlerts.mockResolvedValue([]);
});
afterEach(cleanup);

describe("match detail timeline integration", () => {
  it("adds inspected ticks and enables linked trades only after manual verification, with no extra reader", async () => {
    show();
    await screen.findByRole("button", { name: "Consultar evidências" });
    await waitFor(() => expect(timeline().getByText("Mapa observado: Mirage")).toBeInTheDocument());
    expect(timeline().queryByText("Linha Polymarket observada")).not.toBeInTheDocument();
    expect(fixtures.readTrades).not.toHaveBeenCalled();
    expect(fixtures.markerTrades).toEqual([]);
    const reads = {
      maps: fixtures.readMaps.mock.calls.length,
      detail: fixtures.readDetail.mock.calls.length,
      alerts: fixtures.readAlerts.mock.calls.length,
    };
    fireEvent.click(screen.getByRole("button", { name: "Consultar evidências" }));
    await waitFor(() => expect(timeline().getByText("Compra registrada")).toBeInTheDocument());
    expect(timeline().getByText("Linha Polymarket observada")).toBeInTheDocument();
    expect(fixtures.readTrades).toHaveBeenCalledTimes(1);
    expect(fixtures.markerTrades).toEqual(fixtures.trades);
    expect(fixtures.readMaps).toHaveBeenCalledTimes(reads.maps);
    expect(fixtures.readDetail).toHaveBeenCalledTimes(reads.detail);
    expect(fixtures.readAlerts.mock.calls.length).toBe(reads.alerts + 1);
  });

  it("permanently discards inspected ticks when condition ownership changes", async () => {
    const { client } = show();
    fireEvent.click(await screen.findByRole("button", { name: "Consultar evidências" }));
    await waitFor(() =>
      expect(timeline().getByText("Linha Polymarket observada")).toBeInTheDocument(),
    );
    act(() => {
      client.setQueryData(terminalKeys.verifiedLinks, {
        links: [{ condition_id: condition, match_id: "match-b" }],
      });
    });
    await waitFor(() =>
      expect(timeline().queryByText("Linha Polymarket observada")).not.toBeInTheDocument(),
    );
    expect(timeline().queryByText("Compra registrada")).not.toBeInTheDocument();
    act(() => {
      client.setQueryData(terminalKeys.verifiedLinks, { links: [] });
    });
    await waitFor(() => expect(timeline().getByText(/Consulte evidências/)).toBeInTheDocument());
    expect(timeline().queryByText("Linha Polymarket observada")).not.toBeInTheDocument();
  });

  it("clears the old fixture's inspection across navigation, including returning to it", async () => {
    const { rerender, view } = show();
    fireEvent.click(await screen.findByRole("button", { name: "Consultar evidências" }));
    await waitFor(() =>
      expect(timeline().getByText("Linha Polymarket observada")).toBeInTheDocument(),
    );
    rerender(view("match-b"));
    await screen.findByRole("heading", { name: "Equipe C vs Equipe B" });
    expect(timeline().queryByText("Linha Polymarket observada")).not.toBeInTheDocument();
    expect(timeline().queryByText("Mapa observado: Mirage")).not.toBeInTheDocument();
    rerender(view("match-a"));
    await screen.findByRole("heading", { name: "Equipe A vs Equipe B" });
    expect(timeline().queryByText("Linha Polymarket observada")).not.toBeInTheDocument();
    expect(timeline().getByText(/Consulte evidências/)).toBeInTheDocument();
  });

  it("passes no cached trade markers and no timeline trades after a failed refresh", async () => {
    fixtures.links = [{ condition_id: condition, match_id: "match-a" }];
    const { client } = show();
    await waitFor(() => expect(timeline().getByText("Compra registrada")).toBeInTheDocument());
    expect(fixtures.markerTrades).toEqual(fixtures.trades);
    fixtures.readTrades.mockRejectedValue(new Error("offline"));
    await act(async () => {
      await client.invalidateQueries({
        queryKey: [...terminalKeys.all, "match-trades", "match-a"],
      });
    });
    await waitFor(() =>
      expect(timeline().getByRole("alert")).toHaveTextContent(
        "Não foi possível atualizar negociações",
      ),
    );
    expect(timeline().queryByText("Compra registrada")).not.toBeInTheDocument();
    expect(fixtures.markerTrades).toEqual([]);
    expect(
      client.getQueryData([...terminalKeys.all, "match-trades", "match-a", [condition]]),
    ).toEqual(fixtures.trades);
  });
});
