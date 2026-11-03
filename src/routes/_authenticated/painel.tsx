import { useMemo, useRef, useState, type ReactNode } from "react";
import { Timer } from "lucide-react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { keepPreviousData, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { mergePickMemory } from "@/lib/pick-memory";
import { AppShell, PageHeader } from "@/components/app-shell";
import { EmptyState, NoticeBar, SourceStatusBadge } from "@/components/status";
import { MatchCard } from "@/components/match-card";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  currentUserQuery,
  dataSourcesQuery,
  matchesQuery,
  predictionsQuery,
  backtestQuery,
  recentlyClosedMatchesQuery,
  type ClosedMatchRow,
  type MatchRow,
} from "@/lib/queries";
import { DEFAULT_TZ, dayKey, formatDateTime } from "@/lib/format";
import { useLiveStatus } from "@/lib/use-live-status";
import { readMatchPreferences } from "@/lib/use-favorites";
import { visibleOnMatchBoard } from "@/lib/match-status";
import {
  boardBucket,
  catalogDedupeKeys,
  duplicatesFixture,
  effectiveFixtureStatus,
  kickoffBucket,
} from "@/lib/schedule-board";
import { useNow } from "@/lib/use-now";
import type { PolymarketCatalogGame } from "@/lib/polymarket/market-catalog";
import type { PregameInsight } from "@/lib/engine/pregame";
import { getPregameInsights } from "@/lib/pregame-insights.functions";
import { usePolymarketLiveQuotes } from "@/lib/polymarket/use-live-odds";
import { getPolymarketMarketCatalog } from "@/lib/polymarket.functions";
import { CatalogMatchCard } from "@/components/polymarket-extra-catalog";
import {
  getCatalogTeamAnalyses,
  type CatalogGameAnalysis,
} from "@/lib/polymarket-catalog-analyses.functions";
import type { QuoteResult } from "@/lib/polymarket/market-data";
import { verifiedPolymarketMarket } from "@/lib/polymarket/pick-eligibility";

import { useServerFn } from "@tanstack/react-start";
import {
  Activity,
  ArrowRight,
  BrainCircuit,
  CalendarClock,
  ChevronRight,
  CircleCheck,
  LineChart,
  Radio,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { TeamLogo } from "@/components/pick-card";
import { ArenaRail, BotPerformanceCard, RewardsRail } from "@/components/painel-rail";
import {
  matchesBoardSearch,
  sectionShown,
  STATUS_FILTER_LABEL,
  type BoardStatusFilter,
} from "@/lib/board-view";
import heroOperator from "@/assets/hero-operator.jpg";

export const Route = createFileRoute("/_authenticated/painel")({
  head: () => ({
    meta: [
      { title: "Painel — 7x Intelligence" },
      { name: "description", content: "Partidas, previsões e qualidade dos dados de CS2." },
      { property: "og:title", content: "Painel — 7x Intelligence" },
      { property: "og:description", content: "Partidas, previsões e qualidade dos dados de CS2." },
    ],
  }),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(matchesQuery),
      context.queryClient.ensureQueryData(dataSourcesQuery),
      context.queryClient.ensureQueryData(predictionsQuery),
      context.queryClient.ensureQueryData(backtestQuery),
    ]),
  component: Dashboard,
  pendingComponent: DashboardPending,
  errorComponent: ({ error, reset }) => (
    <AppShell>
      <PageHeader eyebrow="Visão geral" title="Painel" />
      <EmptyState
        title="Não foi possível carregar as partidas"
        description={
          error instanceof Error ? error.message : "Erro desconhecido ao consultar a agenda."
        }
        action={
          <button
            type="button"
            onClick={reset}
            className="rounded-md border px-3 py-1.5 text-xs font-semibold hover:bg-accent"
          >
            Tentar novamente
          </button>
        }
      />
    </AppShell>
  ),
});

function DashboardPending() {
  return (
    <AppShell>
      <PageHeader eyebrow="Central de partidas" title="Painel 7x" />
      <div
        aria-busy="true"
        aria-label="Carregando partidas"
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3"
      >
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-56 rounded-lg" />
        ))}
      </div>
    </AppShell>
  );
}

type BoardItem = { key: string; at: number; market: boolean } & (
  { kind: "fixture"; match: MatchRow } | { kind: "catalog"; game: PolymarketCatalogGame }
);

function Dashboard() {
  const { data: matches } = useSuspenseQuery(matchesQuery);
  const { data: sources } = useSuspenseQuery(dataSourcesQuery);
  const { data: predictions } = useSuspenseQuery(predictionsQuery);
  const { data: backtests } = useSuspenseQuery(backtestQuery);
  const { data: me } = useQuery(currentUserQuery);
  const { data: recentlyClosed } = useQuery(recentlyClosedMatchesQuery);
  const tz = me?.profile?.timezone ?? DEFAULT_TZ;
  const liveStatus = useLiveStatus(Boolean(me?.isAdmin));

  const [tournament, setTournament] = useState("all");
  const [format, setFormat] = useState("all");
  const [team, setTeam] = useState("");
  const [statusFilter, setStatusFilter] = useState<BoardStatusFilter>("all");
  const [date, setDate] = useState("");
  const [marketOnly, setMarketOnly] = useState(false);
  const [showAllUpcoming, setShowAllUpcoming] = useState(false);
  const [closedView, setClosedView] = useState(false);
  const [view, setView] = useState<"live" | "upcoming">("live");
  const [showFilters, setShowFilters] = useState(false);
  // Board classification re-evaluates every 15 s on the client only; the
  // per-second countdown lives inside each card. No extra network requests.
  const tick = useNow(15_000);
  const now = tick ?? Date.now();
  const { query: marketQuery } = usePolymarketLiveQuotes();
  const oddsByMatch = useMemo(() => marketQuery.data?.quotes ?? {}, [marketQuery.data?.quotes]);
  const fetchCatalog = useServerFn(getPolymarketMarketCatalog);
  const catalogQuery = useQuery({
    queryKey: ["cs2_polymarket_catalog_v1"],
    queryFn: () => fetchCatalog(),
    staleTime: 60_000,
    refetchInterval: 2 * 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: 1,
  });

  // The provider can assign different database IDs to the same tournament
  // name. Group by normalized display name, not the internal record ID.
  const tournamentNameKey = (name: string) =>
    name.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase();
  const tournaments = useMemo(() => {
    const names = new Map<string, string>();
    matches.forEach((match) => {
      const name = match.tournament?.name?.trim();
      if (!name) return;
      const key = tournamentNameKey(name);
      if (!names.has(key)) names.set(key, name);
    });
    return [...names.entries()].sort((a, b) =>
      a[1].localeCompare(b[1], "pt-BR", { sensitivity: "base" }),
    );
  }, [matches]);

  const hasVerifiedMarket = (m: MatchRow) => {
    const phase = effectiveFixtureStatus(m, now);
    return phase !== null && verifiedPolymarketMarket(oddsByMatch[m.id], m.id, now, phase);
  };
  const filtered = matches.filter((m) => {
    if (!visibleOnMatchBoard(m, now)) return false;
    if (marketOnly && !hasVerifiedMarket(m)) return false;
    if (
      tournament !== "all" &&
      (!m.tournament?.name || tournamentNameKey(m.tournament.name) !== tournament)
    )
      return false;
    if (format !== "all" && m.format !== format) return false;
    if (
      team &&
      !matchesBoardSearch(
        [
          m.team1?.name,
          m.team1?.short_name,
          m.team2?.name,
          m.team2?.short_name,
          m.tournament?.name,
          m.stage,
        ],
        team,
      )
    )
      return false;
    if (date && (!m.scheduled_at || dayKey(m.scheduled_at, tz) !== date)) return false;
    return true;
  });

  const preferred = readMatchPreferences(me?.profile?.preferences);
  const favorites = filtered.filter(
    (m) =>
      preferred.favoriteMatchIds.includes(m.id) ||
      (m.team1_id !== null && preferred.favoriteTeamIds.includes(m.team1_id)) ||
      (m.team2_id !== null && preferred.favoriteTeamIds.includes(m.team2_id)),
  );
  const bucket = new Map(filtered.map((m) => [m.id, boardBucket(m, now)]));
  const live = filtered.filter((m) => bucket.get(m.id) === "live");
  const verifying = filtered.filter((m) => bucket.get(m.id) === "verifying");

  // Polymarket catalog entries without any local fixture (teams + tournament +
  // tolerant time). Only series-winner markets reach the catalog.
  // Closed fixtures count too: a finished game's market must not linger.
  const localKeys = catalogDedupeKeys(
    matches.filter((m) => visibleOnMatchBoard(m, now)),
    recentlyClosed ?? [],
  );
  const knownMarkets = new Set(Object.values(oddsByMatch).map((q) => q.marketId));
  const catalogOnly = (catalogQuery.data?.games ?? []).filter((g) => {
    if (knownMarkets.has(g.marketId)) return false;
    if (
      duplicatesFixture(
        { team1: g.team1, team2: g.team2, kickoff: g.gameStartTime, tournament: g.tournament },
        localKeys,
      )
    )
      return false;
    if (format !== "all" && g.format !== format) return false;
    if (team && !matchesBoardSearch([g.team1, g.team2, g.tournament], team)) return false;
    if (date && dayKey(g.gameStartTime, tz) !== date) return false;
    if (tournament !== "all" && tournamentNameKey(g.tournament) !== tournament) return false;
    return kickoffBucket(Date.parse(g.gameStartTime), now) !== "hidden";
  });

  const byKickoff = (a: BoardItem, b: BoardItem) =>
    a.at - b.at || Number(b.market) - Number(a.market);
  const fixtureItem = (m: MatchRow): BoardItem => ({
    key: m.id,
    kind: "fixture",
    match: m,
    at: Date.parse(m.scheduled_at ?? ""),
    market: hasVerifiedMarket(m),
  });
  const catalogItem = (g: PolymarketCatalogGame): BoardItem => ({
    key: "pm-" + g.marketId,
    kind: "catalog",
    game: g,
    at: Date.parse(g.gameStartTime),
    market: true,
  });
  const catalogBucket = (g: PolymarketCatalogGame) =>
    kickoffBucket(Date.parse(g.gameStartTime), now);
  const soon = [
    ...filtered
      .filter((m) => ["soon", "awaiting"].includes(bucket.get(m.id) ?? ""))
      .map(fixtureItem),
    ...catalogOnly.filter((g) => catalogBucket(g) !== "upcoming").map(catalogItem),
  ].sort(byKickoff);
  const upcoming = [
    ...filtered.filter((m) => bucket.get(m.id) === "upcoming").map(fixtureItem),
    ...catalogOnly.filter((g) => catalogBucket(g) === "upcoming").map(catalogItem),
  ].sort(byKickoff);
  const visibleUpcoming = showAllUpcoming ? upcoming : upcoming.slice(0, 24);

  // Gamma-only games get a research dossier from imported official history,
  // never registered in the ledger without a confirmed local fixture.
  const standaloneMarketIds = [...soon, ...visibleUpcoming]
    .flatMap((i) => (i.kind === "catalog" ? [i.game.marketId] : []))
    .slice(0, 80);
  const research = useServerFn(getCatalogTeamAnalyses);
  const extraResearchQuery = useQuery({
    queryKey: ["cs2_catalog_research_v1", standaloneMarketIds.join(",")],
    queryFn: () => research({ data: { marketIds: standaloneMarketIds } }),
    enabled: standaloneMarketIds.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 3 * 60_000,
    refetchInterval: 5 * 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: 1,
  });

  // Pregame pick for every confirmed upcoming/live fixture, NOT only those
  // with a market: odds are a comparison, never a precondition of analysis.
  const eligibleIds = filtered
    .filter(
      (m) =>
        m.team1_id &&
        m.team2_id &&
        ["live", "soon", "awaiting", "upcoming", "verifying"].includes(bucket.get(m.id) ?? ""),
    )
    .sort((a, b) => Date.parse(a.scheduled_at ?? "") - Date.parse(b.scheduled_at ?? ""))
    .slice(0, 120)
    .map((m) => m.id)
    .sort();
  const fetchDossiers = useServerFn(getPregameInsights);
  // Cache just the compact dossiers, not thousands of raw historical records.
  // Recheck every three minutes to include newly confirmed finishes.
  const dossierQuery = useQuery({
    queryKey: ["pregame_dossiers_2026", eligibleIds.join(",")],
    queryFn: async () => {
      const groups: string[][] = [];
      for (let i = 0; i < eligibleIds.length; i += 60) groups.push(eligibleIds.slice(i, i + 60));
      const results = await Promise.all(
        groups.map((matchIds) => fetchDossiers({ data: { matchIds } })),
      );
      return {
        insights: Object.assign({}, ...results.map((r) => r.insights)),
        lastUpdated: results[0]?.updatedAt ?? null,
      };
    },
    enabled: eligibleIds.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    refetchInterval: 3 * 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: 0,
  });
  // A pick already shown is never blanked by a refetch gap or status change.
  const insightMemory = useRef<Record<string, PregameInsight>>({});
  const eligibleKey = eligibleIds.join(",");
  const insightByMatchId = useMemo(() => {
    insightMemory.current = mergePickMemory(
      insightMemory.current,
      dossierQuery.data?.insights as Record<string, PregameInsight> | undefined,
      eligibleKey ? eligibleKey.split(",") : [],
    );
    return new Map<string, PregameInsight>(Object.entries(insightMemory.current));
  }, [dossierQuery.data, eligibleKey]);
  const analysisMemory = useRef<Record<string, CatalogGameAnalysis>>({});
  const marketKey = standaloneMarketIds.join(",");
  const catalogAnalyses = useMemo(() => {
    analysisMemory.current = mergePickMemory(
      analysisMemory.current,
      extraResearchQuery.data?.analyses,
      marketKey ? marketKey.split(",") : [],
    );
    return analysisMemory.current;
  }, [extraResearchQuery.data, marketKey]);

  const inFilter = (id: Parameters<typeof sectionShown>[1]) => sectionShown(statusFilter, id);
  const shownCount =
    (inFilter("soon") ? soon.length : 0) +
    (inFilter("live") ? live.length : 0) +
    (inFilter("verifying") ? verifying.length : 0) +
    (inFilter("upcoming") ? upcoming.length : 0);
  const filtersActive = Boolean(
    team ||
    date ||
    marketOnly ||
    tournament !== "all" ||
    format !== "all" ||
    statusFilter !== "all",
  );
  // With filters matching nothing, one empty state replaces every section's.
  const show = (id: Parameters<typeof sectionShown>[1]) =>
    inFilter(id) && !(filtersActive && shownCount === 0);
  const clearFilters = () => {
    setTeam("");
    setDate("");
    setMarketOnly(false);
    setTournament("all");
    setFormat("all");
    setStatusFilter("all");
  };

  const connected = sources.filter((s) => s.status === "connected");
  const noSource = connected.length === 0;

  const closedRows = (recentlyClosed ?? []).filter((m) => {
    if (format !== "all" && m.format !== format) return false;
    if (team && !matchesBoardSearch([m.team1?.name, m.team2?.name, m.tournament?.name], team))
      return false;
    if (
      tournament !== "all" &&
      (!m.tournament?.name || tournamentNameKey(m.tournament.name) !== tournament)
    )
      return false;
    if (date && (!m.scheduled_at || dayKey(m.scheduled_at, tz) !== date)) return false;
    return true;
  });
  const sectionProps = {
    tz,
    insights: insightByMatchId,
    odds: oddsByMatch,
    insightLoading: dossierQuery.isPending,
  };
  const boardProps = {
    ...sectionProps,
    analyses: catalogAnalyses,
    researchLoading: extraResearchQuery.isPending,
    researchError: extraResearchQuery.isError,
  };
  // Three views: live (big HUD cards), upcoming (day-grouped schedule), closed.
  const scheduleItems = [...soon, ...verifying.map(fixtureItem), ...upcoming].sort(byKickoff);
  const visibleSchedule = showAllUpcoming ? scheduleItems : scheduleItems.slice(0, 60);
  const TABS: { id: "live" | "upcoming" | "closed"; label: string; count?: number | undefined }[] =
    [
      { id: "live", label: "Ao vivo", count: live.length },
      { id: "upcoming", label: "Próximas", count: scheduleItems.length },
      { id: "closed", label: "Encerradas", count: recentlyClosed?.length },
    ];
  const activeTab = closedView ? "closed" : view;
  const setTab = (id: "live" | "upcoming" | "closed") => {
    setClosedView(id === "closed");
    if (id !== "closed") setView(id);
  };

  return (
    <AppShell wide>
      <div className="mb-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_26rem]">
        <section
          aria-labelledby="painel-hero-title"
          className="relative min-h-[13rem] overflow-hidden rounded-2xl border border-border/70 bg-card"
        >
          <img
            src={heroOperator}
            alt=""
            width={1600}
            height={640}
            className="pointer-events-none absolute inset-y-0 right-0 h-full w-full object-cover object-[75%_25%] opacity-60 md:w-[70%]"
          />
          <div
            className="absolute inset-0 bg-gradient-to-r from-card via-card/85 to-transparent"
            aria-hidden="true"
          />
          <div className="relative grid h-full gap-4 p-5 md:grid-cols-[minmax(0,1fr)_14rem] md:p-7">
            <div className="flex min-w-0 flex-col justify-center">
              <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                <span className="flex gap-0.5" aria-hidden="true">
                  <i className="h-3.5 w-1 rounded-sm bg-primary" />
                  <i className="h-3.5 w-1 rounded-sm bg-primary/70" />
                  <i className="h-3.5 w-1 rounded-sm bg-primary/40" />
                </span>
                7x Intelligence
              </p>
              <h1
                id="painel-hero-title"
                className="mt-2 font-display text-3xl font-extrabold italic uppercase leading-[0.95] tracking-tight md:text-[2.6rem]"
              >
                Previsões profissionais
                <br />
                para <span className="text-signal">CS2</span>
              </h1>
              <p className="mt-2 max-w-md text-sm text-muted-foreground">
                IA, dados reais e análise de mercado em um só lugar.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setTab("live");
                    document
                      .getElementById("painel-lista")
                      ?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 font-display text-sm font-bold text-primary-foreground shadow-glow transition-transform hover:-translate-y-px"
                >
                  Ver partidas ao vivo <span className="font-mono">({live.length})</span>{" "}
                  <ArrowRight className="size-4" aria-hidden="true" />
                </button>
              </div>
            </div>
            <ul className="hidden flex-col justify-center gap-3 md:flex">
              {(
                [
                  [BrainCircuit, "IA transparente", "Modelos com dados reais, sem odds"],
                  [Activity, "Odds em tempo real", "Polymarket verificado ao vivo"],
                  [LineChart, "WinRate auditável", "Histórico completo e imutável"],
                ] as const
              ).map(([Icon, t, d]) => (
                <li
                  key={t}
                  className="flex items-start gap-2.5 rounded-xl border border-border/50 bg-background/50 p-2.5 backdrop-blur"
                >
                  <Icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{t}</span>
                    <span className="block text-[11px] text-muted-foreground">{d}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>
        <BotPerformanceCard />
      </div>

      {me?.isAdmin && (
        <p className="mb-2 text-[11px] text-muted-foreground">
          {liveStatus.isFetching
            ? "Consultando jogos ao vivo na PandaScore…"
            : liveStatus.isError
              ? "Não foi possível atualizar o status ao vivo: " +
                (liveStatus.error instanceof Error
                  ? liveStatus.error.message
                  : "consulte a Administração")
              : "Status ao vivo verificado automaticamente pela PandaScore enquanto o painel estiver aberto."}
        </p>
      )}
      {dossierQuery.isError && (
        <p className="mb-2 text-xs text-warning">
          Não foi possível atualizar os palpites nesta consulta. O placar e a agenda continuam
          disponíveis.
        </p>
      )}
      {noSource && (
        <div className="mb-4">
          <NoticeBar tone="warning">
            Nenhuma fonte de dados está conectada. Partidas, estatísticas e previsões aparecem aqui
            assim que uma fonte autorizada for configurada.{" "}
            {me?.isAdmin && (
              <Link
                to="/admin"
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                Ver integrações
              </Link>
            )}
          </NoticeBar>
        </div>
      )}

      <div
        id="painel-lista"
        role="search"
        aria-label="Filtrar partidas"
        className="z-20 mb-4 scroll-mt-20 space-y-2 md:sticky md:top-[4.5rem]"
      >
        <div className="flex flex-col gap-2 rounded-2xl border border-border/70 bg-card/95 p-2 backdrop-blur 2xl:flex-row 2xl:items-center">
          <div
            role="tablist"
            aria-label="Status das partidas"
            className="flex min-w-0 gap-1.5 overflow-x-auto"
          >
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={activeTab === t.id}
                onClick={() => setTab(t.id)}
                className={
                  "inline-flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-4 font-display text-sm font-semibold transition-colors " +
                  (activeTab === t.id
                    ? "bg-primary text-primary-foreground shadow-glow"
                    : "bg-surface text-muted-foreground hover:bg-surface-raised hover:text-foreground")
                }
              >
                {t.id === "live" ? (
                  <Radio className="size-4" aria-hidden="true" />
                ) : t.id === "closed" ? (
                  <CircleCheck className="size-4" aria-hidden="true" />
                ) : (
                  <CalendarClock className="size-4" aria-hidden="true" />
                )}
                {t.label}
                {t.count !== undefined && (
                  <span className="font-mono text-xs opacity-80">({t.count})</span>
                )}
              </button>
            ))}
          </div>
          <div className="flex min-w-0 flex-1 items-center gap-2 2xl:justify-end">
            <div className="relative min-w-0 flex-1 2xl:max-w-sm">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                placeholder="Buscar time ou campeonato…"
                value={team}
                onChange={(e) => setTeam(e.target.value)}
                aria-label="Buscar equipe ou torneio"
                className="h-11 rounded-xl pl-9"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              aria-expanded={showFilters}
              aria-controls="painel-filtros"
              className={
                "inline-flex h-11 shrink-0 items-center gap-2 rounded-xl border px-4 text-sm font-semibold transition-colors " +
                (showFilters || (filtersActive && !team)
                  ? "border-primary/60 bg-primary/10 text-foreground"
                  : "border-border/70 text-muted-foreground hover:text-foreground")
              }
            >
              <SlidersHorizontal className="size-4" aria-hidden="true" />
              Filtros
            </button>
          </div>
        </div>
        {showFilters && (
          <div
            id="painel-filtros"
            className="grid gap-2 rounded-2xl border border-border/70 bg-card/95 p-3 backdrop-blur md:grid-cols-[minmax(0,1fr)_10rem_auto]"
          >
            <Select value={tournament} onValueChange={setTournament}>
              <SelectTrigger aria-label="Torneio" className="h-10">
                <SelectValue placeholder="Torneio" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos os torneios</SelectItem>
                {tournaments.map(([key, name]) => (
                  <SelectItem key={key} value={key}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              aria-label="Data"
              className="h-10"
            />
            <div className="flex flex-wrap items-center gap-2">
              <ChipGroup
                label="Formato"
                value={format}
                onChange={setFormat}
                options={[
                  { value: "all", label: "Todos" },
                  { value: "BO1", label: "BO1" },
                  { value: "BO3", label: "BO3" },
                  { value: "BO5", label: "BO5" },
                ]}
              />
              {!closedView && (
                <button
                  type="button"
                  onClick={() => setMarketOnly((v) => !v)}
                  aria-pressed={marketOnly}
                  className={
                    "rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors " +
                    (marketOnly
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border/70 text-muted-foreground hover:text-foreground")
                  }
                >
                  Só com mercado verificado
                </button>
              )}
            </div>
          </div>
        )}
        <p
          className="flex flex-wrap items-center gap-x-3 px-1 text-[11px] text-muted-foreground"
          aria-live="polite"
        >
          <span>
            <span className="font-semibold text-foreground">
              {closedView ? closedRows.length : shownCount}
            </span>{" "}
            {(closedView ? closedRows.length : shownCount) === 1 ? "jogo" : "jogos"}
          </span>
          {!closedView && (
            <span>
              {marketQuery.isPending
                ? "verificando mercados…"
                : marketQuery.isError
                  ? "Polymarket indisponível; nenhum mercado presumido"
                  : Object.keys(oddsByMatch).length + " com preço CLOB verificado"}
            </span>
          )}
          {(filtersActive || closedView) && (
            <button
              type="button"
              onClick={() => {
                clearFilters();
                setClosedView(false);
              }}
              className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
            >
              <X className="size-3" aria-hidden="true" />
              Limpar filtros
            </button>
          )}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-5">
          {closedView ? (
            <ClosedList rows={closedRows} tz={tz} />
          ) : view === "live" ? (
            <>
              {live.length === 0 ? (
                <EmptyState
                  title={
                    filtersActive
                      ? "Nenhum jogo ao vivo corresponde aos filtros"
                      : "Nenhuma partida ao vivo agora"
                  }
                  description="Ao vivo só aparece quando a fonte oficial confirma o início. Veja a agenda das próximas partidas."
                  action={
                    <button
                      type="button"
                      onClick={() => setTab("upcoming")}
                      className="rounded-lg bg-primary px-4 py-2 font-display text-sm font-bold text-primary-foreground"
                    >
                      Ver próximas partidas ({scheduleItems.length})
                    </button>
                  }
                />
              ) : (
                <MatchSection
                  title="Ao vivo"
                  eyebrow="Confirmado pela fonte"
                  items={live}
                  live
                  {...sectionProps}
                  empty=""
                />
              )}
              {soon.length > 0 && (
                <button
                  type="button"
                  onClick={() => setTab("upcoming")}
                  className="flex w-full items-center justify-between gap-3 rounded-xl border border-primary/40 bg-primary/10 px-4 py-3 text-left"
                >
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    <Timer className="size-4 text-primary" aria-hidden="true" />
                    {soon.length} {soon.length === 1 ? "partida começa" : "partidas começam"} nos
                    próximos 20 minutos
                  </span>
                  <span className="text-xs font-semibold text-primary">Ver agenda →</span>
                </button>
              )}
            </>
          ) : (
            <UpcomingSchedule
              items={visibleSchedule}
              total={scheduleItems.length}
              soonKeys={new Set(soon.map((i) => i.key))}
              {...boardProps}
              filtersActive={filtersActive}
              onClear={clearFilters}
              showAll={showAllUpcoming}
              onToggleAll={() => setShowAllUpcoming((v) => !v)}
            />
          )}
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer select-none font-medium text-foreground/80">
              Como o painel funciona
            </summary>
            <p className="mt-2">
              Probabilidade do modelo e preço Polymarket aparecem em colunas separadas; odds nunca
              entram no modelo. O palpite do 7x Bot é pré-jogo e fica congelado no início; nada é
              registrado retroativamente.
            </p>
            <p className="mt-2">
              O painel verifica atualizações a cada 30 segundos enquanto a aba está aberta. Dados ao
              vivo dependem da fonte e podem atrasar.
            </p>
          </details>
        </div>

        <aside
          aria-label="Resumo lateral"
          className="min-w-0 space-y-4 xl:sticky xl:top-16 xl:self-start"
        >
          <RewardsRail />
          <ArenaRail />
          <details className="group rounded-lg border border-border/70 bg-card">
            <summary className="cursor-pointer list-none px-4 py-2.5 font-display text-xs font-bold uppercase tracking-wider">
              Fontes de dados · {connected.length}/{sources.length} conectadas
            </summary>
            <div className="divide-y border-t border-border/60">
              {sources.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium">{s.name}</p>
                    <p className="text-[10px] text-muted-foreground">
                      {s.id === "firecrawl" ? "Último webhook: " : "Atualizado: "}
                      {s.last_sync_at ? formatDateTime(s.last_sync_at, tz) : "nunca"}
                    </p>
                  </div>
                  {s.id === "firecrawl" && s.status === "connected" ? (
                    <Badge variant="success">Webhook</Badge>
                  ) : (
                    <SourceStatusBadge status={s.status} />
                  )}
                </div>
              ))}
            </div>
          </details>
          <Card className="space-y-1.5 p-4 text-xs">
            <p className="font-display font-bold uppercase tracking-wider">Modelo e rankings</p>
            <p className="text-muted-foreground">
              {predictions.length
                ? `Última previsão registrada ${formatDateTime(predictions[0]!.created_at, tz)} · ${predictions[0]!.model_version_id}`
                : "Nenhuma previsão registrada ainda."}
            </p>
            <div className="flex flex-wrap gap-x-3 gap-y-1 pt-1">
              <Link to="/ranking" className="font-semibold text-primary hover:underline">
                Rankings mundiais
              </Link>
              {backtests.length > 0 && (
                <Link to="/historico" className="font-semibold text-primary hover:underline">
                  Histórico e backtest
                </Link>
              )}
            </div>
          </Card>
        </aside>
      </div>
    </AppShell>
  );
}

function ChipGroup<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1">
      <span className="mr-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={
            "rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors " +
            (value === o.value
              ? "border-primary/70 bg-primary/15 text-primary"
              : "border-border/70 text-muted-foreground hover:border-border hover:text-foreground")
          }
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function SectionHead({
  title,
  eyebrow,
  icon,
  count,
}: {
  title: string;
  eyebrow: string;
  icon?: ReactNode;
  count: number;
}) {
  return (
    <div className="flex items-end justify-between gap-2 px-0.5 pb-2.5">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-surface text-primary [&_svg]:size-4">
          {icon ?? <CalendarClock aria-hidden="true" />}
        </span>
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            {eyebrow}
          </p>
          <h2 className="truncate font-display text-lg font-bold">{title}</h2>
        </div>
      </div>
      <span className="shrink-0 rounded-lg bg-surface px-2 py-1 font-mono text-xs tabular-nums text-muted-foreground">
        {count}
      </span>
    </div>
  );
}

function MatchSection({
  title,
  eyebrow,
  items,
  tz,
  empty,
  insights,
  odds,
  insightLoading,
  live,
}: {
  title: string;
  eyebrow: string;
  items: MatchRow[];
  tz: string;
  empty: string;
  insights: Map<string, PregameInsight>;
  odds: Record<string, QuoteResult>;
  insightLoading?: boolean;
  live?: boolean;
}) {
  return (
    <section aria-label={title}>
      <SectionHead
        title={title}
        eyebrow={eyebrow}
        count={items.length}
        icon={
          live ? (
            <span className="size-2 rounded-full bg-destructive" aria-hidden="true" />
          ) : undefined
        }
      />
      {items.length === 0 ? (
        <EmptyState title={empty} />
      ) : (
        <ul className="space-y-2.5">
          {items.map((m) => (
            <li key={m.id}>
              <MatchCard
                match={m}
                tz={tz}
                insight={insights.get(m.id)}
                quote={odds[m.id]}
                insightLoading={insightLoading}
                layout="row"
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function BoardSection({
  title,
  eyebrow,
  icon,
  items,
  total,
  tz,
  empty,
  insights,
  odds,
  analyses,
  researchLoading,
  researchError,
  highlight,
  insightLoading,
}: {
  insightLoading?: boolean;
  highlight?: boolean | undefined;
  title: string;
  eyebrow: string;
  icon?: ReactNode;
  items: BoardItem[];
  total?: number;
  tz: string;
  empty: string;
  insights: Map<string, PregameInsight>;
  odds: Record<string, QuoteResult>;
  analyses: Record<string, CatalogGameAnalysis>;
  researchLoading: boolean;
  researchError: boolean;
}) {
  return (
    <section aria-label={title}>
      <SectionHead title={title} eyebrow={eyebrow} icon={icon} count={total ?? items.length} />
      {items.length === 0 ? (
        <EmptyState title={empty} />
      ) : (
        <ul className="space-y-2.5">
          {items.map((i) => (
            <li key={i.key}>
              {i.kind === "fixture" ? (
                <MatchCard
                  match={i.match}
                  tz={tz}
                  insight={insights.get(i.match.id)}
                  quote={odds[i.match.id]}
                  highlight={highlight}
                  insightLoading={insightLoading}
                  layout="row"
                />
              ) : (
                <CatalogMatchCard
                  game={i.game}
                  report={analyses[i.game.marketId]}
                  loading={researchLoading}
                  researchError={researchError}
                  tz={tz}
                  layout="row"
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function dayLabel(key: string, tz: string, now: number): string {
  const today = dayKey(new Date(now).toISOString(), tz);
  const tomorrow = dayKey(new Date(now + 86400_000).toISOString(), tz);
  if (key === today) return "Hoje";
  if (key === tomorrow) return "Amanhã";
  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "long",
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(key + "T12:00:00Z"));
}

/** Upcoming agenda: day-grouped, lighter schedule lines (live games use the HUD cards). */
function UpcomingSchedule({
  items,
  total,
  soonKeys,
  tz,
  insights,
  odds,
  insightLoading,
  analyses,
  researchLoading,
  researchError,
  filtersActive,
  onClear,
  showAll,
  onToggleAll,
}: {
  items: BoardItem[];
  total: number;
  soonKeys: Set<string>;
  tz: string;
  insights: Map<string, PregameInsight>;
  odds: Record<string, QuoteResult>;
  insightLoading?: boolean;
  analyses: Record<string, CatalogGameAnalysis>;
  researchLoading: boolean;
  researchError: boolean;
  filtersActive: boolean;
  onClear: () => void;
  showAll: boolean;
  onToggleAll: () => void;
}) {
  const now = Date.now();
  const groups = new Map<string, BoardItem[]>();
  for (const i of items) {
    const iso = i.kind === "fixture" ? i.match.scheduled_at : i.game.gameStartTime;
    const k = iso ? dayKey(iso, tz) : "sem-data";
    groups.set(k, [...(groups.get(k) ?? []), i]);
  }
  if (items.length === 0)
    return (
      <EmptyState
        title={
          filtersActive
            ? "Nenhuma partida futura corresponde aos filtros"
            : "Nenhuma partida futura registrada"
        }
        action={
          filtersActive ? (
            <button
              type="button"
              onClick={onClear}
              className="rounded-md border px-3 py-1.5 text-xs font-semibold hover:bg-accent"
            >
              Limpar filtros
            </button>
          ) : undefined
        }
      />
    );
  return (
    <section aria-label="Próximas partidas" className="space-y-4">
      <SectionHead
        title="Próximas partidas"
        eyebrow="Agenda oficial · horário no seu fuso"
        count={total}
      />
      {[...groups.entries()].map(([k, list]) => (
        <div key={k}>
          <h3 className="mb-1.5 flex items-center gap-2 px-1 font-display text-sm font-bold capitalize">
            <CalendarClock className="size-4 text-primary" aria-hidden="true" />
            {k === "sem-data" ? "Horário a confirmar" : dayLabel(k, tz, now)}
            <span className="font-mono text-xs font-normal text-muted-foreground">
              ({list.length})
            </span>
          </h3>
          <Card className="overflow-hidden border-border/70 p-0">
            <ul className="divide-y divide-border/60">
              {list.map((i) => (
                <li key={i.key}>
                  {i.kind === "fixture" ? (
                    <MatchCard
                      match={i.match}
                      tz={tz}
                      insight={insights.get(i.match.id)}
                      quote={odds[i.match.id]}
                      highlight={soonKeys.has(i.key)}
                      insightLoading={insightLoading}
                      layout="schedule"
                    />
                  ) : (
                    <CatalogMatchCard
                      game={i.game}
                      report={analyses[i.game.marketId]}
                      loading={researchLoading}
                      researchError={researchError}
                      tz={tz}
                      layout="schedule"
                    />
                  )}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      ))}
      {total > items.length || showAll ? (
        <button
          type="button"
          onClick={onToggleAll}
          className="w-full rounded-lg border px-3 py-2 text-xs font-semibold hover:bg-accent"
        >
          {showAll ? "Mostrar menos" : "Mostrar todas as " + total + " partidas"}
        </button>
      ) : null}
    </section>
  );
}

/** Official finished/cancelled fixtures of the last 18 h, with verified score. */
function ClosedList({ rows, tz }: { rows: ClosedMatchRow[]; tz: string }) {
  return (
    <section aria-label="Partidas encerradas">
      <SectionHead
        title="Encerradas recentemente"
        eyebrow="Últimas 18 horas · placar oficial"
        count={rows.length}
      />
      {rows.length === 0 ? (
        <EmptyState title="Nenhuma partida encerrada nas últimas 18 horas." />
      ) : (
        <Card className="overflow-hidden border-border/70 p-0">
          <ul className="divide-y divide-border/60">
            {rows.map((m) => {
              const cancelled = m.status === "cancelled";
              const hasScore = !cancelled && m.team1_score !== null && m.team2_score !== null;
              return (
                <li key={m.id}>
                  <Link
                    to="/partidas/$matchId"
                    params={{ matchId: m.id }}
                    className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 py-2.5 hover:bg-surface-raised focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary md:grid-cols-[6.75rem_minmax(0,1fr)_8rem_1rem] md:gap-x-4"
                  >
                    <span className="hidden font-mono text-[11px] tabular-nums text-muted-foreground md:block">
                      {formatDateTime(m.scheduled_at, tz)}
                    </span>
                    <div className="min-w-0 space-y-1">
                      <p className="truncate text-[10px] text-muted-foreground">
                        {m.format ? m.format + " · " : ""}
                        {m.tournament?.name ?? "Torneio não informado"}
                        <span className="md:hidden"> · {formatDateTime(m.scheduled_at, tz)}</span>
                      </p>
                      {(
                        [
                          [m.team1, m.team1_id, m.team1_score],
                          [m.team2, m.team2_id, m.team2_score],
                        ] as const
                      ).map(([t, id, sc], i) => (
                        <div key={i} className="flex min-w-0 items-center gap-2">
                          <TeamLogo url={t?.logo_url} name={t?.name ?? "A definir"} size="size-5" />
                          <span
                            className={
                              "min-w-0 flex-1 truncate text-sm " +
                              (m.winner_team_id && m.winner_team_id === id
                                ? "font-bold"
                                : "text-muted-foreground")
                            }
                          >
                            {t?.name ?? "A definir"}
                          </span>
                          {hasScore && (
                            <span className="font-mono text-sm font-semibold tabular-nums md:hidden">
                              {sc}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="text-right">
                      {hasScore && (
                        <p className="hidden font-mono text-base font-bold tabular-nums md:block">
                          {m.team1_score}–{m.team2_score}
                        </p>
                      )}
                      <Badge variant={cancelled ? "warning" : "secondary"} className="text-[9px]">
                        {cancelled ? "CANCELADA" : "ENCERRADA"}
                      </Badge>
                    </div>
                    <ChevronRight
                      className="hidden size-4 text-muted-foreground group-hover:text-primary md:block"
                      aria-hidden="true"
                    />
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      <Link
        to="/partidas-anteriores"
        className="mt-2 inline-block text-xs font-semibold text-primary hover:underline"
      >
        Ver todas as partidas anteriores →
      </Link>
    </section>
  );
}
