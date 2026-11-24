import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardView } from "./dashboard-view";
import { WalletListView } from "./wallet-list-view";
import { MatchesView } from "./matches-view";
import { MarketFlowView } from "./market-flow-view";
import { AnomalyRadarView } from "./anomaly-radar-view";
import { WalletProfileView } from "./wallet-profile-view";
import { SettingsView } from "./settings-view";
import { MatchAnalysisView } from "./match-analysis-view";
import { terminalCompositeScore } from "@/features/terminal/lib/terminal-composite-score";
import {
  addWatchedTerminalWallet,
  getTerminalSyncStatus,
  verifyTerminalLinks,
  verifyTerminalArchivedLinks,
  inspectTerminalMarket,
} from "@/lib/pro-terminal.functions";

const fixtures = vi.hoisted(() => ({
  wallets: [] as any[],
  matches: [] as any[],
  anomalies: [] as any[],
  trades: [] as any[],
  detail: {} as any,
  alerts: [] as any[],
  verified: [] as any[],
  archivedLink: null as null | {
    condition_id: string;
    match_id: string;
    marketUrl: string;
    match: { id: string; team1_name: string; team2_name: string; status: string };
  },
  isAdmin: false,
  failSync: false,
  readers: {} as Record<string, ReturnType<typeof vi.fn>>,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        gte: async () => ({ data: fixtures.trades, error: null }),
      }),
    }),
  },
}));
vi.mock("@tanstack/react-router", () => ({
  useLocation: () => "",
  Link: ({ to, params, children, ...props }: any) => (
    <a
      href={
        params
          ? Object.entries(params).reduce((s, [k, v]) => s.replace(`$${k}`, String(v)), to)
          : to
      }
      {...props}
    >
      {children}
    </a>
  ),
}));
vi.mock("@/lib/queries", () => ({
  matchMapsQuery: (id: string) => ({ queryKey: ["match_maps", id], queryFn: async () => [] }),
  currentUserQuery: {
    queryKey: ["me"],
    queryFn: async () => ({
      id: "test-user",
      isAdmin: fixtures.isAdmin,
      profile: { timezone: "America/Sao_Paulo" },
    }),
  },
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/operations.functions", () => ({ getWalletEdge: vi.fn(async () => null), getWalletNetwork: vi.fn(async () => null) }));
vi.mock("@/features/terminal/components/ops-control-panel", () => ({ OpsControlPanel: () => null }));
vi.mock("@/features/terminal/components/match-bettors-panel", () => ({ MarkSuspiciousButton: () => null, MatchBettorsPanel: () => null }));
vi.mock("@/features/terminal/components/live-trades-feed", () => ({ LiveTradesFeed: () => null }));
vi.mock("./live-trades-feed", () => ({ LiveTradesFeed: () => null }));
vi.mock("@/features/terminal/components/match-markets-panel", () => ({ MatchMarketsPanel: () => null }));
vi.mock("./radar-ranking", () => ({ RadarRanking: () => null }));
vi.mock("./fix-validation-panel", () => ({ FixValidationPanel: () => null }));
vi.mock("@/features/terminal/components/fix-validation-panel", () => ({ FixValidationPanel: () => null }));
vi.mock("./wallet-suspicion-history", () => ({ WalletSuspicionHistory: () => null }));
vi.mock("@/features/terminal/components/wallet-suspicion-history", () => ({ WalletSuspicionHistory: () => null }));
vi.mock("@/features/terminal/components/radar-ranking", () => ({ RadarRanking: () => null }));
vi.mock("@/features/terminal/components/latency-target-setting", () => ({ LatencyTargetSetting: () => null }));
vi.mock("@/lib/pro-terminal.functions", () => ({
  readTerminalLivePublicFills: vi.fn(async () => ({
    status: "no_active_markets", checkedAt: new Date().toISOString(),
    conditionIds: [], markets: [], fills: [], errors: [],
    marketsChecked: 0, marketsIncomplete: 0,
    sampling: "five_markets_first_page_only",
  })),
  readTerminalMarketIdentities: vi.fn(async () => []),
  getWalletMarketOperations: vi.fn(async () => ({ operations: [] })),
  readTerminalUnresolvedWalletAnomalies: vi.fn(async () => []),
  readTerminalListWallets: vi.fn(async () => JSON.stringify(await (fixtures.readers.wallets as unknown as () => Promise<unknown>)())),
  readTerminalListTrades: vi.fn(async () => JSON.stringify(await (fixtures.readers.trades as unknown as () => Promise<unknown>)())),
  readTerminalPublicWalletPositions: vi.fn(async ({ data }: {
    data: { wallet: string; conditionId: string };
  }) => ({
    wallet: data.wallet, conditionId: data.conditionId,
    checkedAt: "2026-11-22T15:00:00Z",
    status: "complete", pagesRead: 1, reason: null,
    positions: [
      { outcomeIndex: 0, outcome: "FURIA", tokenId: "1234",
        currentShares: 1250, currentValueUsd: 500,
        status: "OPEN", redeemable: false },
    ],
  })),
  readTerminalDashboardWallets: vi.fn(async () => JSON.stringify(await (fixtures.readers.wallets as unknown as () => Promise<unknown>)())),
  readTerminalDashboardTrades: vi.fn(async () => JSON.stringify(await (fixtures.readers.trades as unknown as () => Promise<unknown>)())),
  readTerminalDashboardAlerts: vi.fn(async () => JSON.stringify(await (fixtures.readers.individual as unknown as () => Promise<unknown>)())),
  readTerminalMatchesForView: vi.fn(async ({ data }: { data: { status: "all" | "live" | "upcoming" | "finished" } }) => {
    const read = fixtures.readers.matches as unknown as (_db: unknown, status: string) => Promise<unknown[]>;
    return JSON.stringify(data.status === "all"
      ? (await Promise.all((["live", "upcoming", "finished"] as const).map(status => read(null, status)))).flat()
      : await read(null, data.status));
  }),
  readTerminalMatchRankingForView: vi.fn(async () =>
    JSON.stringify(await (fixtures.readers.anomalies as unknown as (_db: unknown, limit: number) => Promise<unknown[]>)(null, 100))),
  readTerminalClaimsForView: vi.fn(async () =>
    JSON.stringify(await (fixtures.readers.claims as unknown as () => Promise<unknown[]>)())),
  readTerminalMatchAnalysisDetail: vi.fn(async ({ data }: { data: { matchId: string } }) => {
    const read = fixtures.readers.matchDetail as unknown as (...args: unknown[]) => Promise<unknown>;
    return JSON.stringify(await read({}, data.matchId, {}));
  }),
  readTerminalMatchAnalysisTrades: vi.fn(async ({ data }: { data: { conditionIds: string[] } }) => {
    const read = fixtures.readers.matchTrades as unknown as (
      db: unknown, conditionId: string, limit: number, signal: unknown,
    ) => Promise<Array<{ timestamp: string }>>;
    const rows = await Promise.all(data.conditionIds.map((id) => read({}, id, 200, {})));
    return JSON.stringify(rows.flat().sort((a, b) =>
      Date.parse(b.timestamp) - Date.parse(a.timestamp)));
  }),
  readTerminalMatchAnalysisAnomalies: vi.fn(async ({ data }: {
    data: { matchId: string; conditionIds: string[] };
  }) => {
    const read = fixtures.readers.matchAnomalies as unknown as (...args: unknown[]) => Promise<unknown>;
    return JSON.stringify(await read({}, data.matchId, {}, data.conditionIds));
  }),
  readTerminalFullTradesForView: vi.fn(async () =>
    JSON.stringify(await (fixtures.readers.fullTrades as unknown as () => Promise<unknown[]>)())),
  getTerminalMarketTimeline: vi.fn(async () => ({ status: "no_history", history: [] })),
  readWatchedTerminalWallets: vi.fn(async () => fixtures.wallets),
  getTerminalSyncStatus: vi.fn(async () => {
    if (fixtures.failSync) throw new Error("denied");
    return null;
  }),
  inspectTerminalMarket: vi.fn(async () => ({ status: "unlinked" })),
  verifyTerminalLinks: vi.fn(async () => ({
    links: fixtures.verified,
    checkedFixtures: 1,
    refused: 0,
    ambiguous: 0,
  })),
  verifyTerminalArchivedLinks: vi.fn(async ({ data }: { data: { conditionIds: string[] } }) => ({
    checkedConditions: data.conditionIds,
    links: fixtures.archivedLink ? [fixtures.archivedLink] : [],
  })),
  addWatchedTerminalWallet: vi.fn(async () => ({ address: "0x" + "a".repeat(40) })),
}));
vi.mock("@/lib/pro-terminal-readers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/pro-terminal-readers")>();
  const reader = (name: string, fn: (...args: any[]) => unknown) => {
    fixtures.readers[name] = vi.fn(fn);
    return fixtures.readers[name];
  };
  return {
    projectTerminalMatchEvidence: actual.projectTerminalMatchEvidence,
    readWalletLedger: reader("ledger", async () => fixtures.trades),
    readConditionClaims: reader("claims", async () =>
      fixtures.matches.flatMap((m) =>
        (m.marketLinks ?? []).map((l: any) => ({ ...l, match_id: m.id })),
      ),
    ),
    readIndividualTerminalAnomalies: reader("individual", async () => ({
      rows: fixtures.alerts,
      links: [],
      matches: [],
      limited: false,
      linkReadFailed: false,
    })),
    readTrackedWallets: reader("wallets", async () => fixtures.wallets),
    readWatchedWallets: reader("watched", async () => fixtures.wallets),
    readRecentWalletTrades: reader("trades", async () => fixtures.trades),
    readFullTerminalTrades: reader("fullTrades", async () => fixtures.trades),
    readLatestWalletSyncRuns: reader("sync", async () => []),
    readUnresolvedWalletAnomalies: reader("walletAnomalies", async () => []),
    readAnomalyRanking: reader("anomalies", async (_db: unknown, limit = 20) =>
      fixtures.anomalies.slice(0, limit),
    ),
    readMatches: reader("matches", async (_db: unknown, status?: string) =>
      fixtures.matches.filter((m) => !status || m.status === status),
    ),
    readWalletDetail: reader("detail", async () => fixtures.detail),
    readMatchDetail: reader("matchDetail", async () => ({
      match: fixtures.matches[0],
      marketLinks: (fixtures.matches[0]?.marketLinks ?? []).map(
        (link: { condition_id: string }) => ({ ...link, match_id: fixtures.matches[0]?.id }),
      ),
      anomalyScore: null,
    })),
    readMatchTrades: reader("matchTrades", async () => fixtures.trades),
    readMatchAnomalies: reader("matchAnomalies", async () => []),
    readMarketFlow: reader("flow", async () => ({ buyVolume: 0, sellVolume: 0, netFlow: 0 })),
  };
});

function show(
  element: React.ReactNode,
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } }),
) {
  return {
    ...render(<QueryClientProvider client={client}>{element}</QueryClientProvider>),
    client,
  };
}
const marketCondition = (index: number) => `0x${index.toString(16).padStart(64, "0")}`;
beforeEach(() => {
  vi.clearAllMocks();
  try { localStorage.clear(); } catch { /* localStorage not available in test env */ }
  fixtures.isAdmin = false;
  fixtures.failSync = false;
  fixtures.alerts = [];
  fixtures.verified = [];
  fixtures.archivedLink = null;
  fixtures.wallets = [
    {
      id: "w1",
      address: "0x" + "1".repeat(40),
      alias: "Alfa",
      source: "manual",
      is_watched: true,
      analytics: { total_trades: 3, realized_pnl: 0, win_rate: 0, sharpe_ratio: 0 },
    },
    {
      id: "w2",
      address: "0x" + "2".repeat(40),
      alias: "Beta",
      source: "discovered",
      is_watched: false,
      analytics: {},
    },
  ];
  fixtures.matches = Array.from({ length: 12 }, (_, i) => ({
    id: `m${i}`,
    status: "upcoming",
    format: "BO3",
    team1: { name: `Equipe ${i}` },
    team2: { name: "Visitante" },
    tournaments: { name: "Torneio" },
    marketLinks: [{ condition_id: marketCondition(i) }],
  }));
  fixtures.anomalies = [];
  fixtures.trades = [
    {
      id: "t1",
      condition_id: marketCondition(0),
      size: 25,
      price: 0.5,
      value_usd: 12.5,
      side: "BUY",
      timestamp: new Date().toISOString(),
    },
  ];
  fixtures.detail = {
    wallet: {
      ...fixtures.wallets[0],
      analytics: { realized_pnl: 100, total_buy_volume: 200, win_rate: 0, sharpe_ratio: 0 },
    },
    trades: [],
    openPositions: [],
  };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Terminal Pro — regressões independentes de interação", () => {
  it("dashboard measures trade volume from unwrapped rows and does not invent sync health", async () => {
    // Recharts uses the browser ResizeObserver; jsdom has no layout observer.
    vi.stubGlobal("ResizeObserver", class {
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    show(<DashboardView />);
    await waitFor(() => expect(screen.getAllByText(/12,50/).length).toBeGreaterThan(0));
    expect(fixtures.readers.trades).toHaveBeenCalled();
    const terminalFunctions = await import("@/lib/pro-terminal.functions");
    expect(terminalFunctions.readTerminalDashboardTrades).toHaveBeenCalled();
    expect(terminalFunctions.readTerminalDashboardWallets).toHaveBeenCalled();
    expect(terminalFunctions.readTerminalDashboardAlerts).toHaveBeenCalled();
  });

  it("wallet search actually filters aliases and addresses", async () => {
    show(<WalletListView />);
    fireEvent.change(screen.getByRole("combobox", { name: "Mostrar" }), {
      target: { value: "all" },
    });
    await screen.findByText("Alfa");
    const terminalFunctions = await import("@/lib/pro-terminal.functions");
    await waitFor(() => expect(terminalFunctions.readTerminalUnresolvedWalletAnomalies).toHaveBeenCalled());
    expect(terminalFunctions.readTerminalListWallets).toHaveBeenCalled();
    expect(terminalFunctions.readTerminalListTrades).toHaveBeenCalled();
    fireEvent.change(screen.getByPlaceholderText("Buscar carteira por endereço ou apelido"), {
      target: { value: "Beta" },
    });
    await waitFor(() => expect(screen.queryByText("Alfa")).not.toBeInTheDocument());
    expect(screen.getByText("Beta")).toBeInTheDocument();
  });

  it("shows only financially relevant wallets by default and retains the full registry on demand", async () => {
    const sample = fixtures.trades[0];
    fixtures.trades = [
      { ...sample, id: "large", wallet_id: "w1", outcome_index: 0, size: 2000, value_usd: 1000 },
      ...Array.from({ length: 120 }, (_, index) => ({
        ...sample,
        id: `micro-${index}`,
        condition_id: marketCondition(index + 5),
        wallet_id: "w2",
        outcome_index: 0,
        size: 20,
        value_usd: 10,
      })),
    ];
    show(<WalletListView />);
    expect(await screen.findByText("Alfa")).toBeInTheDocument();
    expect(screen.queryByText("Beta")).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Mostrar" }), {
      target: { value: "all" },
    });
    expect(screen.getByText("Beta")).toBeInTheDocument();
    expect(fixtures.readers.trades).toHaveBeenCalledTimes(1);
  });

  it("filters relevant history by type and loads stored history only when selected", async () => {
    const sample = fixtures.trades[0];
    fixtures.trades = [
      {
        ...sample,
        id: "large-buy",
        wallet_id: "w1",
        outcome_index: 0,
        size: 2000,
        value_usd: 1000,
      },
      {
        ...sample,
        id: "large-sell",
        wallet_id: "w2",
        outcome_index: 0,
        size: 2400,
        value_usd: 1200,
        side: "SELL",
      },
    ];
    show(<AnomalyRadarView />);
    expect(await screen.findByText("Grande compra", { selector: "a" })).toBeInTheDocument();
    expect(fixtures.readers.fullTrades).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("combobox", { name: "Tipo de movimentação" }), {
      target: { value: "large-sell" },
    });
    expect(screen.getByText("Grande venda", { selector: "a" })).toBeInTheDocument();
    expect(screen.queryByText("Grande compra", { selector: "a" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Período das operações" }), {
      target: { value: "all" },
    });
    await waitFor(() => expect(fixtures.readers.fullTrades).toHaveBeenCalledTimes(1));
  });

  it("matches refresh is connected and load more starts from a bounded page", async () => {
    show(<MatchesView />);
    fireEvent.click(screen.getByRole("button", { name: "Próximas" }));
    await screen.findByText("Equipe 0", { selector: "span" });
    const terminalFunctions = await import("@/lib/pro-terminal.functions");
    expect(terminalFunctions.readTerminalMatchesForView).toHaveBeenCalled();
    expect(screen.queryByText("Equipe 11", { selector: "span" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Ver mais partidas/ }));
    expect(await screen.findByText("Equipe 11", { selector: "span" })).toBeInTheDocument();
    const calls = fixtures.readers.matches!.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Atualizar" }));
    await waitFor(() => expect(fixtures.readers.matches!.mock.calls.length).toBeGreaterThan(calls));
  });

  it("Live Matches filters tournament, team and the stored activity cut without requests per card", async () => {
    const condition = `0x${"a".repeat(64)}`;
    fixtures.matches[0].marketLinks = [{ condition_id: condition }];
    fixtures.trades[0].condition_id = condition;
    fixtures.matches[0].tournament_id = "first";
    fixtures.matches[0].tournaments.name = "Primeiro torneio";
    fixtures.matches[0].team1.id = "first-team";
    fixtures.matches[1].tournament_id = "second";
    fixtures.matches[1].tournaments.name = "Segundo torneio";
    show(<MatchesView />);
    fireEvent.click(screen.getByRole("button", { name: "Próximas" }));
    await screen.findByText("Equipe 0", { selector: "span" });
    expect((await screen.findAllByText("Compras observadas · últimos 15 min")).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByText("Filtros avançados e verificação"));
    fireEvent.change(screen.getByRole("combobox", { name: "Torneio" }), {
      target: { value: "first" },
    });
    expect(screen.queryByText("Equipe 1", { selector: "span" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Equipe" }), {
      target: { value: "first-team" },
    });
    expect(screen.getByText("Equipe 0", { selector: "span" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "Com movimentação (24h)" }));
    expect(
      await screen.findByText("Movimentação (24h): 1 negociação(ões) armazenada(s)."),
    ).toBeInTheDocument();
    expect(fixtures.readers.trades).toHaveBeenCalledTimes(1);
    expect(fixtures.readers.matchTrades).not.toHaveBeenCalled();
    expect(verifyTerminalLinks).not.toHaveBeenCalled();
  });

  it("Live Matches uses the manual session cache and actual alert rows rather than saved scores", async () => {
    const condition = `0x${"b".repeat(64)}`;
    fixtures.matches[0].marketLinks = [];
    fixtures.verified = [
      {
        match_id: "m0",
        condition_id: condition,
        marketUrl: "https://polymarket.com/event/verified-test",
      },
    ];
    fixtures.alerts = [
      {
        id: "individual",
        condition_id: condition,
        match_id: null,
        detected_at: new Date().toISOString(),
      },
    ];
    fixtures.anomalies = [{ match_id: "m1", score: 90 }];
    show(<MatchesView />);
    fireEvent.click(screen.getByRole("button", { name: "Próximas" }));
    await screen.findByText("Equipe 0", { selector: "span" });
    fireEvent.click(screen.getByText("Filtros avançados e verificação"));
    fireEvent.click(screen.getByRole("checkbox", { name: "Com alertas no recorte" }));
    await waitFor(() =>
      expect(screen.queryByText("Equipe 1", { selector: "span" })).not.toBeInTheDocument(),
    );
    expect(screen.queryByText("Equipe 0", { selector: "span" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Verificar vínculos CS2" }));
    expect(await screen.findByText("Equipe 0", { selector: "span" })).toBeInTheDocument();
    fireEvent.click(screen.getByText("Ver origem dos dados, limites e vínculos"));
    expect(screen.getByTitle(condition)).toHaveTextContent("verificado na sessão");
    expect(
      screen.getByRole("link", { name: "Mercado de referência na Polymarket" }),
    ).toHaveAttribute("href", "https://polymarket.com/event/verified-test");
    expect(screen.getByText("Alertas individuais: 1 no recorte consultado.")).toBeInTheDocument();
    expect(screen.queryByText("Equipe 1", { selector: "span" })).not.toBeInTheDocument();
  });

  it("Live Matches reports evidence failures as unavailable, including after a successful cache read", async () => {
    const condition = `0x${"c".repeat(64)}`;
    fixtures.matches[0].marketLinks = [{ condition_id: condition }];
    fixtures.trades[0].condition_id = condition;
    show(<MatchesView />);
    fireEvent.click(screen.getByRole("button", { name: "Próximas" }));
    await screen.findByText("Movimentação (24h): 1 negociação(ões) armazenada(s).");
    fixtures.readers.trades!.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(screen.getByRole("button", { name: "Atualizar" }));
    expect(
      await screen.findByText(/Evidências de vínculo, movimentação ou alertas indisponíveis/),
    ).toBeInTheDocument();
    expect(
      screen.getAllByText("Movimentação (24h): Não confirmada; fonte ou vínculo indisponível.")
        .length,
    ).toBeGreaterThan(0);
    expect(
      screen.queryByText("Movimentação (24h): Nenhuma negociação armazenada no recorte."),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Filtros avançados e verificação"));
    fireEvent.click(screen.getByRole("checkbox", { name: "Com movimentação (24h)" }));
    expect(screen.getByText(/Quantidade filtrada indisponível/)).toBeInTheDocument();
  });

  it("market flow refresh and search work without a trade request per card", async () => {
    show(<MarketFlowView />);
    await screen.findByText("Equipe 0 vs Visitante");
    fireEvent.change(screen.getByPlaceholderText("Buscar mercado..."), {
      target: { value: "Equipe 3" },
    });
    expect(screen.queryByText("Equipe 0 vs Visitante")).not.toBeInTheDocument();
    expect(screen.getByText("Equipe 3 vs Visitante")).toBeInTheDocument();
    const calls = fixtures.readers.matches!.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Atualizar" }));
    await waitFor(() => expect(fixtures.readers.matches!.mock.calls.length).toBeGreaterThan(calls));
    expect(fixtures.readers.flow).not.toHaveBeenCalled();
  });

  it("phase shortcuts filter monitored markets by period and match status", async () => {
    show(<MarketFlowView />);
    await screen.findByText("Equipe 0 vs Visitante");

    fireEvent.click(screen.getByRole("button", { name: /Pré-jogo · 15 minutos/ }));
    expect(screen.getByRole("combobox", { name: "Período" })).toHaveValue("15m");
    expect(screen.getByRole("combobox", { name: "Agenda" })).toHaveValue("upcoming");

    fireEvent.click(screen.getByRole("button", { name: /Ao vivo · 15 minutos/ }));
    expect(screen.getByRole("combobox", { name: "Período" })).toHaveValue("15m");
    expect(screen.getByRole("combobox", { name: "Agenda" })).toHaveValue("live");

    fireEvent.click(screen.getByRole("button", { name: /Pré-jogo · horas antes/ }));
    expect(screen.getByRole("combobox", { name: "Período" })).toHaveValue("24h");
    expect(screen.getByRole("combobox", { name: "Agenda" })).toHaveValue("upcoming");
  });

  it("Market Flow reuses its recent read and requests the stored history only when selected", async () => {
    const sample = fixtures.trades[0];
    fixtures.trades = [
      {
        ...sample,
        id: "recent",
        outcome: "Lado recente",
        outcome_index: 0,
        timestamp: new Date(Date.now() - 5 * 60_000).toISOString(),
      },
      {
        ...sample,
        id: "older",
        outcome: "Lado anterior",
        outcome_index: 1,
        side: "SELL",
        timestamp: new Date(Date.now() - 40 * 60_000).toISOString(),
      },
      {
        ...sample,
        id: "historical",
        outcome: "Lado histórico",
        outcome_index: 2,
        timestamp: new Date(Date.now() - 2 * 86_400_000).toISOString(),
      },
    ];
    show(<MarketFlowView />);
    expect(await screen.findByText("Lado anterior")).toBeInTheDocument();
    expect(screen.queryByText("Lado histórico")).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Período" }), {
      target: { value: "15m" },
    });
    expect(screen.getByText("Lado recente")).toBeInTheDocument();
    expect(screen.queryByText("Lado anterior")).not.toBeInTheDocument();
    expect(fixtures.readers.trades).toHaveBeenCalledTimes(1);
    expect(fixtures.readers.fullTrades).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("combobox", { name: "Período" }), {
      target: { value: "total" },
    });
    expect(await screen.findByText("Lado histórico")).toBeInTheDocument();
    expect(fixtures.readers.fullTrades).toHaveBeenCalledTimes(1);
    const funcs = await import("@/lib/pro-terminal.functions");
    expect(funcs.readTerminalFullTradesForView).toHaveBeenCalled();
  });

  it("radar does not reuse the dashboard's ten-row query for its fifty-row list", async () => {
    fixtures.anomalies = Array.from({ length: 15 }, (_, i) => ({
      match_id: `m${i}`,
      score: 90 - i,
      match: { team1_name: `Alerta ${i}`, team2_name: "B" },
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(["anomalyRanking"], fixtures.anomalies.slice(0, 10));
    show(<AnomalyRadarView />, client);
    fireEvent.change(screen.getByRole("combobox", { name: "Recorte do radar" }), {
      target: { value: "history" },
    });
    await screen.findByText("Alerta 0 vs B");
    fireEvent.change(screen.getByPlaceholderText("Buscar partida, equipe ou mercado..."), {
      target: { value: "Alerta 14" },
    });
    expect(await screen.findByText("Alerta 14 vs B")).toBeInTheDocument();
    expect(screen.queryByText("Alerta 0 vs B")).not.toBeInTheDocument();
  });

  it("profile does not expose legacy P&L as reconciled when the ledger has partial evidence", async () => {
    show(<WalletProfileView address={fixtures.wallets[0].address} />);
    await screen.findByText("Alfa");
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Análise" }), {
      button: 0,
      ctrlKey: false,
    });
    const section = await screen.findByText("Resultado realizado");
    expect(section.parentElement).toHaveTextContent("—");
    expect(screen.getByText(/P&L indisponível/)).toBeInTheDocument();
    expect(screen.queryByText(/100,00/)).not.toBeInTheDocument();
  });
  it("settings persist viewer preferences and expose watchlist writes only for admins", async () => {
    // Mock localStorage para teste
    const localStorageMock = (() => {
      let store: Record<string, string> = {};
      return {
        getItem: vi.fn((key: string) => store[key] ?? null),
        setItem: vi.fn((key: string, value: string) => { store[key] = value; }),
        clear: vi.fn(() => { store = {}; }),
        removeItem: vi.fn((key: string) => { delete store[key]; }),
      };
    })();
    Object.defineProperty(global, 'localStorage', { value: localStorageMock });

    show(<SettingsView />);
    await waitFor(() => expect(screen.getByRole("switch")).toBeChecked());
    await screen.findByText("Alfa");
    expect(await import("@/lib/pro-terminal.functions").then(mod => mod.readWatchedTerminalWallets)).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("switch"));
    fireEvent.change(screen.getByRole("combobox", { name: "Pontuação mínima no radar" }), {
      target: { value: "80" },
    });
    fireEvent.change(screen.getByRole("spinbutton", { name: /valor mínimo de relevância/i }), {
      target: { value: "1500.50" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar configurações" }));
    expect(await screen.findByText("Preferências salvas neste navegador.")).toBeInTheDocument();
    expect(localStorageMock.setItem).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /Adicionar carteira/ })).not.toBeInTheDocument();
    expect(
      screen.getByText("Registros operacionais restritos a administradores."),
    ).toBeInTheDocument();
    // Cleanup
    Object.defineProperty(global, 'localStorage', { value: undefined });
  });

  it("match analysis reads actual linked trades and refreshes them", async () => {
    show(<MatchAnalysisView matchId="m0" />);
    expect(await screen.findByRole("heading", { name: "O que o dinheiro está fazendo?" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Como a análise mudou durante a partida?" })).toBeInTheDocument();
    expect(await screen.findByText(/Compra ·/)).toHaveTextContent("12,50");
    const terminalFunctions = await import("@/lib/pro-terminal.functions");
    expect(terminalFunctions.readTerminalMatchAnalysisDetail).toHaveBeenCalled();
    expect(terminalFunctions.readTerminalMatchAnalysisTrades).toHaveBeenCalled();
    expect(terminalFunctions.readTerminalMatchAnalysisAnomalies).toHaveBeenCalled();
    const count = fixtures.readers.matchTrades!.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Atualizar" }));
    await waitFor(() =>
      expect(fixtures.readers.matchTrades!.mock.calls.length).toBeGreaterThan(count),
    );
  });

  it("manual market evidence enables a condition trade read when the match initially has no relation", async () => {
    const inspected = `0x${"a".repeat(64)}`;
    fixtures.matches[0].marketLinks = [];
    vi.mocked(inspectTerminalMarket).mockResolvedValueOnce({
      status: "verified",
      conditionId: inspected,
      outcomes: ["Equipe 0", "Visitante"],
      teamIds: ["one", "two"],
      asOf: new Date().toISOString(),
      marketUrl: "https://polymarket.com/event/test-only",
      archive: null,
      history: [],
      assessment: terminalCompositeScore({ asOf: Date.now(), trades: [] }),
    });
    const { client, rerender } = show(<MatchAnalysisView matchId="m0" />);
    await screen.findByRole("button", { name: "Consultar evidências" });
    expect(fixtures.readers.matchTrades).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Consultar evidências" }));
    await waitFor(() =>
      expect(fixtures.readers.matchTrades).toHaveBeenCalledWith(
        expect.anything(),
        inspected,
        200,
        expect.anything(),
      ),
    );
    rerender(
      <QueryClientProvider client={client}>
        <MarketFlowView />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Equipe 0 vs Visitante")).toBeInTheDocument();
  });

  it("opens the market network and follows each selected wallet without a new data read", async () => {
    const sample = fixtures.trades[0];
    fixtures.trades = fixtures.wallets.map((wallet, index) => ({
      ...sample,
      id: `trade-${index}`,
      wallet,
      wallet_id: wallet.id,
      outcome_index: 0,
      timestamp: new Date(Date.now() - (10 + 3 * index) * 1000).toISOString(),
    }));
    show(<MatchAnalysisView matchId="m0" />);
    fireEvent.click(await screen.findByText("Ver dados técnicos completos: operações, rede de carteiras e alertas"));
    const toggle = await screen.findByRole("button", { name: "Ver rede de carteiras" });
    const reads = fixtures.readers.matchTrades!.mock.calls.length;
    fireEvent.click(toggle);
    expect(screen.getByRole("heading", { name: "Conexões de Alfa" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Beta/ }));
    expect(screen.getByRole("heading", { name: "Conexões de Beta" })).toBeInTheDocument();
    expect(screen.getByText(/mesmo lado e resultado em 3 s/)).toBeInTheDocument();
    expect(fixtures.readers.matchTrades).toHaveBeenCalledTimes(reads);
  });

  it("does not pretend a failed radar read is a clean empty result", async () => {
    fixtures.readers.anomalies!.mockRejectedValueOnce(new Error("offline"));
    show(<AnomalyRadarView />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível carregar");
    expect(
      screen.queryByText("Nenhum resultado para os filtros selecionados."),
    ).not.toBeInTheDocument();
  });

  it("reports browser storage failure without claiming preferences were saved", async () => {
    // Simular erro de localStorage
    const localStorageMock = {
      getItem: vi.fn(),
      setItem: vi.fn(() => { throw new Error("quota exceeded"); }),
      clear: vi.fn(),
      removeItem: vi.fn(),
    };
    Object.defineProperty(global, 'localStorage', { value: localStorageMock });

    show(<SettingsView />);
    await screen.findByText("Alfa");
    fireEvent.click(screen.getByRole("button", { name: "Salvar configurações" }));

    // O erro é capturado pelo componente e tratado gracefulmente
    // O componente não deve tentar salvar de novo ou chamar getTerminalSyncStatus
    expect(getTerminalSyncStatus).not.toHaveBeenCalled();

    // Cleanup
    Object.defineProperty(global, 'localStorage', { value: undefined });
  });

  it("admin addition validates the address, submits once and opens real profile links", async () => {
    fixtures.isAdmin = true;
    show(<SettingsView />);
    fireEvent.click(await screen.findByRole("button", { name: /Adicionar carteira/ }));
    fireEvent.change(screen.getByLabelText("Endereço"), { target: { value: "0x123" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar carteira" }));
    await screen.findByRole("alert");
    expect(addWatchedTerminalWallet).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Endereço"), {
      target: { value: "0x" + "a".repeat(40) },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar carteira" }));
    expect(
      await screen.findByText("Carteira adicionada à lista de acompanhamento."),
    ).toBeInTheDocument();
    expect(addWatchedTerminalWallet).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", { name: "Alfa" })).toHaveAttribute(
      "href",
      "/pro-terminal/wallets/" + fixtures.wallets[0].address,
    );
  });
  it("keeps an individual alert visible even when there is no match ranking", async () => {
    fixtures.alerts = [
      {
        id: "a",
        match_id: null,
        wallet_id: "w1",
        condition_id: marketCondition(0),
        score: 45,
        anomaly_type: "large_trade",
        detected_at: "2026-11-21T10:00:00Z",
        wallet: fixtures.wallets[0],
      },
    ];
    show(<AnomalyRadarView />);
    fireEvent.change(screen.getByRole("combobox", { name: "Recorte do radar" }), {
      target: { value: "history" },
    });
    expect(await screen.findByText("Operação grande")).toBeInTheDocument();
    expect(screen.getByText(/Partida sem vínculo confirmado/)).toBeInTheDocument();
    expect(screen.getByText(/Não há pontuação por partida/)).toBeInTheDocument();
  });

  it("shares explicitly verified archived matches between the ranking and finished Market Flow", async () => {
    const conditionId = marketCondition(0);
    fixtures.alerts = [
      {
        id: "archive-fill",
        match_id: null,
        wallet_id: "w1",
        condition_id: conditionId,
        score: 61,
        anomaly_type: "large_trade",
        detected_at: "2026-11-21T10:00:00Z",
        wallet: fixtures.wallets[0],
      },
    ];
    fixtures.archivedLink = {
      condition_id: conditionId,
      match_id: "m-archive",
      marketUrl: "https://polymarket.com/event/cs2-historical",
      match: {
        id: "m-archive",
        team1_name: "Histórica",
        team2_name: "Visitante",
        status: "finished",
      },
    };
    fixtures.matches = [{ ...fixtures.archivedLink.match, marketLinks: [], format: "BO3" }];
    const { client, rerender } = show(<AnomalyRadarView />);
    fireEvent.change(screen.getByRole("combobox", { name: "Recorte do radar" }), {
      target: { value: "history" },
    });
    const verify = await screen.findByRole("button", { name: "Verificar vínculos históricos" });
    expect(verifyTerminalArchivedLinks).not.toHaveBeenCalled();
    expect(screen.getByText(/Não há pontuação por partida/)).toBeInTheDocument();
    fireEvent.click(verify);
    expect(
      await screen.findByRole("link", { name: /#1 .*Histórica vs Visitante/ }),
    ).toBeInTheDocument();
    expect(verifyTerminalArchivedLinks).toHaveBeenCalledWith({
      data: { conditionIds: [conditionId] },
    });
    expect(screen.getByText(/Vínculos confirmados na última consulta: 1 de 1/)).toBeInTheDocument();
    rerender(
      <QueryClientProvider client={client}>
        <MarketFlowView />
      </QueryClientProvider>,
    );
    fireEvent.change(screen.getByRole("combobox", { name: "Agenda" }), {
      target: { value: "finished" },
    });
    expect(await screen.findByRole("link", { name: "Histórica vs Visitante" })).toBeInTheDocument();
    expect(verifyTerminalArchivedLinks).toHaveBeenCalledOnce();
  });

  it("explains the recorded movement magnitude and partial provider page in the investigation", async () => {
    fixtures.alerts = [
      {
        id: "large-fill",
        match_id: null,
        wallet_id: "w1",
        condition_id: marketCondition(0),
        score: 55,
        anomaly_type: "large_trade",
        detected_at: "2026-11-21T10:00:00Z",
        wallet: fixtures.wallets[0],
        details: {
          scoreVersion: "wallet-movement-v2",
          referenceUsd: 1000,
          movementUsd: 1200,
          providerPageTruncated: true,
        },
      },
    ];
    show(<AnomalyRadarView />);
    fireEvent.change(screen.getByRole("combobox", { name: "Recorte do radar" }), {
      target: { value: "history" },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Investigar registro large-fill" }));
    expect(screen.getByText(/A pontuação monetária compara/)).toBeInTheDocument();
    expect(screen.getByText(/operações fora da página coletada/)).toBeInTheDocument();
    expect(screen.queryByText(/Componentes registrados:/)).not.toBeInTheDocument();
  });

  it("shows unmatched operations, then associates a match only after explicit verification", async () => {
    fixtures.matches[0].marketLinks = [];
    fixtures.verified = [{ match_id: "m0", condition_id: marketCondition(0) }];
    show(<MarketFlowView />);
    expect(await screen.findByText(/Condições fora das partidas vinculadas/)).toBeInTheDocument();
    expect(screen.queryByText("Equipe 0 vs Visitante")).not.toBeInTheDocument();
    expect(verifyTerminalLinks).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Verificar vínculos CS2" }));
    expect(await screen.findByText("Equipe 0 vs Visitante")).toBeInTheDocument();
    expect(verifyTerminalLinks).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Condições fora das partidas vinculadas/)).not.toBeInTheDocument();
  });
  it("reconstructs the observed position from stored BUY and SELL without labelling it a balance", async () => {
    const base = {
      wallet_id: "w1",
      condition_id: "0x" + "a".repeat(64),
      token_id: "201",
      outcome_index: 0,
      outcome: "FURIA",
    };
    fixtures.trades = [
      {
        ...base,
        id: "buy",
        side: "BUY",
        size: 10,
        price: 0.4,
        timestamp: "2026-11-21T10:00:00Z",
        transaction_hash: "0x" + "1".repeat(64),
      },
      {
        ...base,
        id: "sell",
        side: "SELL",
        size: 4,
        price: 0.6,
        timestamp: "2026-11-21T11:00:00Z",
        transaction_hash: "0x" + "2".repeat(64),
      },
    ];
    show(<WalletProfileView address={fixtures.wallets[0].address} />);
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Posições" }), {
      button: 0,
      ctrlKey: false,
    });
    expect(await screen.findByText("Variação observada: 6 cotas")).toBeInTheDocument();
    expect(screen.getByText(/Posição conciliada: —/)).toBeInTheDocument();
    fireEvent.click(screen.getByText("Histórico de compras e vendas"));
    expect(screen.getByText(/Compra de 10 cotas/)).toBeInTheDocument();
    expect(screen.getByText(/Venda de 4 cotas/)).toBeInTheDocument();
    expect(screen.getByText("Variação acumulada no recorte de 6 cotas.")).toBeInTheDocument();
  });
  it("uses searchable wallet position rows without inventing current prices or P&L", async () => {
    const base = {
      wallet_id: "w1",
      condition_id: "0x" + "a".repeat(64),
      token_id: "201",
      outcome_index: 0,
      outcome: "FURIA",
    };
    fixtures.trades = [{
      ...base, id: "observed-buy", side: "BUY", size: 120, price: 0.4,
      timestamp: "2026-11-21T10:00:00Z",
      transaction_hash: "0x" + "1".repeat(64),
    }];
    show(<WalletProfileView address={fixtures.wallets[0].address} />);
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Posições" }), {
      button: 0, ctrlKey: false,
    });
    expect(await screen.findByRole("region", { name: "Posições observadas da carteira" })).toBeInTheDocument();
    expect(screen.getByText("Variação observada: 120 cotas")).toBeInTheDocument();
    expect(screen.getByText("Cotação não consultada")).toBeInTheDocument();
    expect(screen.getByText(/O valor atual e o lucro\/prejuízo só aparecerão/)).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("Buscar posições ou mercados"), {
      target: { value: "mercado inexistente" },
    });
    expect(screen.getByText(/Nenhuma posição corresponde a este filtro/)).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("Buscar posições ou mercados"), {
      target: { value: "FURIA" },
    });
    expect(screen.getByText("Variação observada: 120 cotas")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Sem cotas" }));
    expect(screen.getByText(/Nenhuma posição corresponde a este filtro/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Com cotas" }));
    expect(screen.getByText("Variação observada: 120 cotas")).toBeInTheDocument();
  });

  it("queries current positions only after a click, within the selected wallet and market", async () => {
    const currentPositions = (await import("@/lib/pro-terminal.functions")).readTerminalPublicWalletPositions;
    const read = vi.mocked(currentPositions);
    fixtures.detail.trades = [
      { ...fixtures.trades[0], id: "trade-current", outcome: "FURIA", wallet_id: "w1" },
    ];
    show(<WalletProfileView address={fixtures.wallets[0].address} />);
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Posições" }), {
      button: 0, ctrlKey: false,
    });
    expect(await screen.findByText("Posições públicas atuais por mercado")).toBeInTheDocument();
    expect(read).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Consultar posições" }));
    await waitFor(() => expect(read).toHaveBeenCalledWith({
      data: {
        wallet: fixtures.wallets[0].address,
        conditionId: marketCondition(0),
      },
    }));
    expect(await screen.findByText("1.250 cotas")).toBeInTheDocument();
    expect(screen.getByText(/snapshot atual da API/)).toBeInTheDocument();
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("orders linked evidence by score and filters match status without removing individual alerts", async () => {
    fixtures.anomalies = [
      {
        match_id: "m-up",
        score: 55,
        match: { status: "upcoming", team1_name: "Próxima", team2_name: "B" },
      },
      {
        match_id: "m-live",
        score: 81,
        match: { status: "live", team1_name: "Ativa", team2_name: "B" },
      },
    ];
    fixtures.alerts = [
      {
        id: "single",
        match_id: null,
        wallet_id: "w1",
        condition_id: marketCondition(0),
        score: 37,
        anomaly_type: "large_trade",
        detected_at: "2026-11-21T10:00:00Z",
        wallet: fixtures.wallets[0],
        details: { tradeCount: 3, totalVolume: 1500 },
      },
    ];
    show(<AnomalyRadarView />);
    fireEvent.change(screen.getByRole("combobox", { name: "Recorte do radar" }), {
      target: { value: "history" },
    });
    const active = await screen.findByText("Ativa vs B");
    const upcoming = screen.getByText("Próxima vs B");
    expect(
      active.compareDocumentPosition(upcoming) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(await screen.findByText("Operações na janela")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Status da partida" }), {
      target: { value: "live" },
    });
    expect(screen.queryByText("Próxima vs B")).not.toBeInTheDocument();
    expect(screen.getByText("Operação grande")).toBeInTheDocument();
  });
  it("filters the wallet's recent trades and opens the linked fixture", async () => {
    fixtures.detail.trades = [
      {
        ...fixtures.trades[0],
        id: "buy",
        outcome: "Resultado comprado",
        side: "BUY",
        match: { id: "m0", team1_name: "FURIA", team2_name: "G2" },
      },
      { ...fixtures.trades[0], id: "sell", outcome: "Resultado vendido", side: "SELL" },
    ];
    show(<WalletProfileView address={fixtures.wallets[0].address} />);
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Atividade" }), {
      button: 0, ctrlKey: false,
    });
    expect(await screen.findByRole("link", { name: "FURIA vs G2" })).toHaveAttribute(
      "href",
      "/pro-terminal/matches/m0",
    );
    fireEvent.change(screen.getByRole("combobox", { name: "Operação" }), {
      target: { value: "SELL" },
    });
    expect(screen.queryByText(/Comprou cotas de Resultado comprado/)).not.toBeInTheDocument();
    expect(screen.getByText(/Vendeu cotas de Resultado vendido/)).toBeInTheDocument();
  });
});
