import { useMemo, useRef, useState, type ReactNode } from "react";
import { Timer } from "lucide-react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { keepPreviousData, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { mergePickMemory } from "@/lib/pick-memory";
import { Activity, CalendarClock, Radio, Sigma } from "lucide-react";
import { AppShell, PageHeader } from "@/components/app-shell";
import { EmptyState, NoticeBar, SectionTitle, SourceStatusBadge } from "@/components/status";
import { MatchCard } from "@/components/match-card";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { currentUserQuery, dataSourcesQuery, matchesQuery, predictionsQuery, backtestQuery, recentlyClosedMatchesQuery, type MatchRow } from "@/lib/queries";
import { DEFAULT_TZ, dayKey, formatDateTime } from "@/lib/format";
import { useLiveStatus } from "@/lib/use-live-status";
import { readMatchPreferences } from "@/lib/use-favorites";
import { visibleOnMatchBoard } from "@/lib/match-status";
import { boardBucket, catalogDedupeKeys, duplicatesFixture, effectiveFixtureStatus, kickoffBucket } from "@/lib/schedule-board";
import { useNow } from "@/lib/use-now";
import type { PolymarketCatalogGame } from "@/lib/polymarket/market-catalog";
import type { PregameInsight } from "@/lib/engine/pregame";
import { getPregameInsights } from "@/lib/pregame-insights.functions";
import { usePolymarketLiveQuotes } from "@/lib/polymarket/use-live-odds";
import { getPolymarketMarketCatalog } from "@/lib/polymarket.functions";
import { CatalogMatchCard } from "@/components/polymarket-extra-catalog";
import {getCatalogTeamAnalyses,type CatalogGameAnalysis} from "@/lib/polymarket-catalog-analyses.functions";
import type { QuoteResult } from "@/lib/polymarket/market-data";
import { verifiedPolymarketMarket } from "@/lib/polymarket/pick-eligibility";

import { useServerFn } from "@tanstack/react-start";
import { Search, X } from "lucide-react";
import { matchesBoardSearch, sectionShown, STATUS_FILTER_LABEL, type BoardStatusFilter } from "@/lib/board-view";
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
      <EmptyState title="Não foi possível carregar as partidas"
        description={error instanceof Error ? error.message : "Erro desconhecido ao consultar a agenda."}
        action={<button type="button" onClick={reset} className="rounded-md border px-3 py-1.5 text-xs font-semibold hover:bg-accent">Tentar novamente</button>} />
    </AppShell>
  ),
});

function DashboardPending() {
  return (
    <AppShell>
      <PageHeader eyebrow="Central de partidas" title="Painel 7x" />
      <div aria-busy="true" aria-label="Carregando partidas" className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-56 rounded-lg" />)}
      </div>
    </AppShell>
  );
}

type BoardItem = { key: string; at: number; market: boolean } & (
  { kind: "fixture"; match: MatchRow } | { kind: "catalog"; game: PolymarketCatalogGame });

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
  // Board classification re-evaluates every 15 s on the client only; the
  // per-second countdown lives inside each card. No extra network requests.
  const tick = useNow(15_000);
  const now = tick ?? Date.now();
  const {query:marketQuery}=usePolymarketLiveQuotes();
  const oddsByMatch=useMemo(()=>marketQuery.data?.quotes??{},[marketQuery.data?.quotes]);
  const fetchCatalog=useServerFn(getPolymarketMarketCatalog);
  const catalogQuery=useQuery({
    queryKey:["cs2_polymarket_catalog_v1"],
    queryFn:()=>fetchCatalog(),
    staleTime:60_000,refetchInterval:2*60_000,
    refetchIntervalInBackground:false,refetchOnWindowFocus:true,retry:1,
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
      a[1].localeCompare(b[1], "pt-BR", { sensitivity: "base" }));
  }, [matches]);

  const hasVerifiedMarket = (m: MatchRow) => {
    const phase = effectiveFixtureStatus(m, now);
    return phase !== null && verifiedPolymarketMarket(oddsByMatch[m.id], m.id, now, phase);
  };
  const filtered = matches.filter((m) => {
    if (!visibleOnMatchBoard(m, now)) return false;
    if (marketOnly && !hasVerifiedMarket(m)) return false;
    if (tournament !== "all" &&
        (!m.tournament?.name || tournamentNameKey(m.tournament.name) !== tournament)) return false;
    if (format !== "all" && m.format !== format) return false;
    if (team && !matchesBoardSearch([m.team1?.name, m.team1?.short_name, m.team2?.name, m.team2?.short_name, m.tournament?.name, m.stage], team)) return false;
    if (date && (!m.scheduled_at || dayKey(m.scheduled_at, tz) !== date)) return false;
    return true;
  });

  const preferred = readMatchPreferences(me?.profile?.preferences);
  const favorites = filtered.filter((m) => preferred.favoriteMatchIds.includes(m.id) ||
    (m.team1_id !== null && preferred.favoriteTeamIds.includes(m.team1_id)) ||
    (m.team2_id !== null && preferred.favoriteTeamIds.includes(m.team2_id)));
  const bucket = new Map(filtered.map((m) => [m.id, boardBucket(m, now)]));
  const live = filtered.filter((m) => bucket.get(m.id) === "live");
  const verifying = filtered.filter((m) => bucket.get(m.id) === "verifying");

  // Polymarket catalog entries without any local fixture (teams + tournament +
  // tolerant time). Only series-winner markets reach the catalog.
  // Closed fixtures count too: a finished game's market must not linger.
  const localKeys = catalogDedupeKeys(matches.filter((m) => visibleOnMatchBoard(m, now)), recentlyClosed ?? []);
  const knownMarkets = new Set(Object.values(oddsByMatch).map((q) => q.marketId));
  const catalogOnly = (catalogQuery.data?.games ?? []).filter((g) => {
    if (knownMarkets.has(g.marketId)) return false;
    if (duplicatesFixture({ team1: g.team1, team2: g.team2, kickoff: g.gameStartTime, tournament: g.tournament }, localKeys)) return false;
    if (format !== "all" && g.format !== format) return false;
    if (team && !matchesBoardSearch([g.team1, g.team2, g.tournament], team)) return false;
    if (date && dayKey(g.gameStartTime, tz) !== date) return false;
    if (tournament !== "all" && tournamentNameKey(g.tournament) !== tournament) return false;
    return kickoffBucket(Date.parse(g.gameStartTime), now) !== "hidden";
  });

  const byKickoff = (a: BoardItem, b: BoardItem) => a.at - b.at || Number(b.market) - Number(a.market);
  const fixtureItem = (m: MatchRow): BoardItem => ({ key: m.id, kind: "fixture", match: m,
    at: Date.parse(m.scheduled_at ?? ""), market: hasVerifiedMarket(m) });
  const catalogItem = (g: PolymarketCatalogGame): BoardItem => ({ key: "pm-" + g.marketId, kind: "catalog", game: g,
    at: Date.parse(g.gameStartTime), market: true });
  const catalogBucket = (g: PolymarketCatalogGame) => kickoffBucket(Date.parse(g.gameStartTime), now);
  const soon = [
    ...filtered.filter((m) => ["soon", "awaiting"].includes(bucket.get(m.id) ?? "")).map(fixtureItem),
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
    .flatMap((i) => i.kind === "catalog" ? [i.game.marketId] : []).slice(0, 80);
  const research=useServerFn(getCatalogTeamAnalyses);
  const extraResearchQuery=useQuery({
    queryKey:["cs2_catalog_research_v1",standaloneMarketIds.join(",")],
    queryFn:()=>research({data:{marketIds:standaloneMarketIds}}),
    enabled:standaloneMarketIds.length>0,placeholderData:keepPreviousData,
    staleTime:3*60_000,refetchInterval:5*60_000,
    refetchIntervalInBackground:false,refetchOnWindowFocus:true,retry:1,
  });

  // Pregame pick for every confirmed upcoming/live fixture, NOT only those
  // with a market: odds are a comparison, never a precondition of analysis.
  const eligibleIds = filtered
    .filter((m) => m.team1_id && m.team2_id && ["live", "soon", "awaiting", "upcoming", "verifying"].includes(bucket.get(m.id) ?? ""))
    .sort((a, b) => Date.parse(a.scheduled_at ?? "") - Date.parse(b.scheduled_at ?? ""))
    .slice(0, 120).map((m) => m.id).sort();
  const fetchDossiers=useServerFn(getPregameInsights);
  // Cache just the compact dossiers, not thousands of raw historical records.
  // Recheck every three minutes to include newly confirmed finishes.
  const dossierQuery=useQuery({
    queryKey:["pregame_dossiers_2026",eligibleIds.join(",")],
    queryFn:async()=>{
      const groups:string[][]=[];
      for(let i=0;i<eligibleIds.length;i+=60)
        groups.push(eligibleIds.slice(i,i+60));
      const results=await Promise.all(groups.map(matchIds=>
        fetchDossiers({data:{matchIds}})));
      return {insights:Object.assign({},...results.map(r=>r.insights)),
        lastUpdated:results[0]?.updatedAt??null};
    },
    enabled:eligibleIds.length>0,placeholderData:keepPreviousData,
    staleTime:60_000,refetchInterval:3*60_000,
    refetchIntervalInBackground:false,refetchOnWindowFocus:true,retry:0,
  });
  // A pick already shown is never blanked by a refetch gap or status change.
  const insightMemory=useRef<Record<string,PregameInsight>>({});
  const eligibleKey=eligibleIds.join(",");
  const insightByMatchId=useMemo(()=>{
    insightMemory.current=mergePickMemory(insightMemory.current,
      dossierQuery.data?.insights as Record<string,PregameInsight>|undefined,eligibleKey?eligibleKey.split(","):[]);
    return new Map<string,PregameInsight>(Object.entries(insightMemory.current));
  },[dossierQuery.data,eligibleKey]);
  const analysisMemory=useRef<Record<string,CatalogGameAnalysis>>({});
  const marketKey=standaloneMarketIds.join(",");
  const catalogAnalyses=useMemo(()=>{
    analysisMemory.current=mergePickMemory(analysisMemory.current,
      extraResearchQuery.data?.analyses,marketKey?marketKey.split(","):[]);
    return analysisMemory.current;
  },[extraResearchQuery.data,marketKey]);

  const inFilter = (id: Parameters<typeof sectionShown>[1]) => sectionShown(statusFilter, id);
  const shownCount = (inFilter("soon") ? soon.length : 0) + (inFilter("live") ? live.length : 0) +
    (inFilter("verifying") ? verifying.length : 0) + (inFilter("upcoming") ? upcoming.length : 0);
  const filtersActive = Boolean(team || date || marketOnly || tournament !== "all" || format !== "all" || statusFilter !== "all");
  // With filters matching nothing, one empty state replaces every section's.
  const show = (id: Parameters<typeof sectionShown>[1]) => inFilter(id) && !(filtersActive && shownCount === 0);
  const clearFilters = () => {
    setTeam(""); setDate(""); setMarketOnly(false); setTournament("all"); setFormat("all"); setStatusFilter("all");
  };

  const connected = sources.filter((s) => s.status === "connected");
  const noSource = connected.length === 0;

  return (
    <AppShell>
      <section aria-labelledby="painel-hero-title" className="relative mb-5 overflow-hidden rounded-xl border hud-edge bg-card">
        <img src={heroOperator} alt="" width={1600} height={640}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-right opacity-70" />
        <div className="absolute inset-0 bg-gradient-to-r from-background via-background/85 to-background/10" aria-hidden="true" />
        <div className="relative px-5 pb-5 pt-6 md:px-7 md:pt-8">
          <p className="label-caps flex items-center gap-2 text-primary"><span className="h-px w-5 bg-primary" aria-hidden="true" />Central de partidas · CS2</p>
          <h1 id="painel-hero-title" className="mt-2 max-w-xl text-2xl font-bold uppercase leading-tight tracking-wide md:text-4xl">
            Painel <span className="text-signal">7x</span>
          </h1>
          <p className="mt-2 max-w-lg text-sm text-muted-foreground">
            Agenda oficial, palpite pré-jogo do bot e mercado lado a lado. Só dados de fontes conectadas; horários no seu fuso.
          </p>
          <div className="mt-5 grid grid-cols-2 gap-2 lg:max-w-3xl lg:grid-cols-4">
            <Stat icon={<CalendarClock />} label="Partidas oficiais" value={filtered.length} />
            <Stat icon={<Radio />} label="Ao vivo agora" value={live.length} live={live.length > 0} />
            <Stat icon={<Sigma />} label="Análises pré-jogo" value={dossierQuery.data ? Object.keys(dossierQuery.data.insights ?? {}).length : dossierQuery.isFetching ? "…" : "—"} />
            <Stat icon={<Activity />} label="Mercados CS2 na Polymarket" value={catalogQuery.data?.total??(catalogQuery.isPending?"…":"—")} />
          </div>
        </div>
      </section>
      {me?.isAdmin && (
        <p className="mb-3 text-xs text-muted-foreground">
          {liveStatus.isFetching ? "Consultando jogos ao vivo na PandaScore…" : liveStatus.isError
            ? "Não foi possível atualizar o status ao vivo: " + (liveStatus.error instanceof Error ? liveStatus.error.message : "consulte a Administração")
            : "Status de partidas em andamento verificado automaticamente pela PandaScore enquanto o painel estiver aberto."}
        </p>
      )}
      {dossierQuery.isError&&<p className="mb-3 text-xs text-warning">
        Não foi possível atualizar os palpites históricos nesta consulta.
        O placar e a agenda continuam disponíveis.
      </p>}
      <details className="mb-5 text-xs text-muted-foreground">
        <summary className="cursor-pointer select-none font-medium text-foreground/80">
          Como o painel funciona
        </summary>
        <p className="mt-2">
          Modelos de resultados e preços Polymarket são mostrados lado a lado, incluindo jogos ao vivo.
          Quando eles divergem, o alerta aparece em vez de declarar 50/50 como consenso.
          Palpites in-play não são registrados retroativamente como pré-jogo.
        </p>
        <p className="mt-2">
          O painel verifica atualizações a cada 30 segundos enquanto a aba está aberta.
          Dados de partidas ao vivo são publicados pela fonte e podem chegar com atraso.
        </p>
      </details>

      {noSource && (
        <div className="mb-6">
          <NoticeBar tone="warning">
            Nenhuma fonte de dados está conectada. Partidas, estatísticas e previsões aparecem aqui assim que uma fonte autorizada for configurada.{" "}
            {me?.isAdmin && (
              <Link to="/admin" className="font-medium text-primary underline-offset-4 hover:underline">
                Ver integrações
              </Link>
            )}
          </NoticeBar>
        </div>
      )}

      <div role="group" aria-label="Status das partidas" className="mb-3 flex gap-1 overflow-x-auto rounded-lg border bg-surface p-1">
        {(Object.keys(STATUS_FILTER_LABEL) as BoardStatusFilter[]).map((k) => (
          <button key={k} type="button" aria-pressed={statusFilter === k} onClick={() => setStatusFilter(k)}
            className={"min-h-9 whitespace-nowrap rounded-md px-3.5 font-display text-xs font-semibold uppercase tracking-wider transition-colors " + (statusFilter === k
              ? "bg-primary text-primary-foreground shadow-glow" : "text-muted-foreground hover:bg-accent hover:text-foreground")}>
            {k === "live" && <span className="mr-1.5 inline-block size-1.5 rounded-full bg-destructive align-middle" aria-hidden="true" />}
            {STATUS_FILTER_LABEL[k]}
          </button>
        ))}
        <Link to="/partidas-anteriores" className="min-h-9 whitespace-nowrap rounded-md px-3.5 py-2.5 font-display text-xs font-semibold uppercase tracking-wider text-muted-foreground hover:bg-accent hover:text-foreground">
          Encerradas →
        </Link>
      </div>

      <Card role="search" aria-label="Filtrar partidas" className="z-20 mb-6 md:sticky md:top-2 space-y-3 border-border/70 bg-surface/95 p-3 backdrop-blur supports-[backdrop-filter]:bg-surface/80">
        <div className="grid gap-2 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,10rem)]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input placeholder="Buscar equipe ou torneio" value={team} onChange={(e) => setTeam(e.target.value)}
              aria-label="Buscar equipe ou torneio" className="pl-8" />
          </div>
          <Select value={tournament} onValueChange={setTournament}>
            <SelectTrigger aria-label="Torneio"><SelectValue placeholder="Torneio" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os torneios</SelectItem>
              {tournaments.map(([key, name]) => (
                <SelectItem key={key} value={key}>{name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Data" />
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <ChipGroup label="Formato" value={format} onChange={setFormat}
            options={[{ value: "all", label: "Todos" }, { value: "BO1", label: "BO1" }, { value: "BO3", label: "BO3" }, { value: "BO5", label: "BO5" }]} />
          <button type="button" onClick={() => setMarketOnly((v) => !v)} aria-pressed={marketOnly}
            className={"rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors " + (marketOnly
              ? "border-primary bg-primary text-primary-foreground" : "border-border/70 text-muted-foreground hover:text-foreground")}>
            Só com mercado verificado
          </button>
          {filtersActive && <button type="button" onClick={clearFilters}
            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
            <X className="size-3" aria-hidden="true" />Limpar filtros
          </button>}
        </div>
        <p className="text-[11px] text-muted-foreground" aria-live="polite">
          <span className="font-semibold text-foreground">{shownCount}</span> {shownCount === 1 ? "jogo exibido" : "jogos exibidos"}
          {" · "}
          {marketQuery.isPending?"verificando mercados…":
            marketQuery.isError?"falha ao consultar a Polymarket; nenhum mercado é presumido ativo":
            Object.keys(oddsByMatch).length+" com preço CLOB verificado"+(
              catalogQuery.data?" · "+catalogQuery.data.total+" eventos no catálogo CS2":"")}
        </p>
      </Card>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
        <div className="min-w-0 space-y-8 lg:col-span-2">
          {filtersActive && shownCount === 0 && (
            <EmptyState title="Nenhum jogo corresponde aos filtros"
              description="Os filtros só mudam a exibição; nenhum jogo foi removido. Ajuste a busca, o status ou o formato."
              action={<button type="button" onClick={clearFilters} className="rounded-md border px-3 py-1.5 text-xs font-semibold hover:bg-accent">Limpar filtros</button>} />
          )}
          {show("soon") && <BoardSection title="Começando em breve" eyebrow="Próximos 20 minutos" icon={<Timer className="size-4" />}
            items={soon} highlight tz={tz} insights={insightByMatchId} odds={oddsByMatch} insightLoading={dossierQuery.isPending}
            analyses={catalogAnalyses} researchLoading={extraResearchQuery.isPending}
            researchError={extraResearchQuery.isError}
            empty="Nenhum confronto começa nos próximos 20 minutos." />}
          {show("live") && <MatchSection title="Ao vivo" eyebrow="Confirmado pela fonte" items={live} insights={insightByMatchId} odds={oddsByMatch} insightLoading={dossierQuery.isPending} tz={tz} empty="Nenhuma partida ao vivo confirmada pela fonte." />}
          {show("favorites") && favorites.length > 0 && <MatchSection title="Meus favoritos e equipes seguidas ★" eyebrow="Acompanhando" items={favorites}
            tz={tz} insights={insightByMatchId} odds={oddsByMatch} insightLoading={dossierQuery.isPending} empty="Nenhuma partida favorita." />}
          {show("verifying") && (verifying.length>0 || statusFilter === "verifying") && <MatchSection title="Status em verificação" eyebrow="Agenda alterada"
            items={verifying} insights={insightByMatchId} odds={oddsByMatch} insightLoading={dossierQuery.isPending} tz={tz} empty="Nenhuma partida em verificação." />}
          {catalogQuery.isError&&
            <Card className="p-3 text-xs text-warning">
              Catálogo Polymarket indisponível agora; os jogos da fonte oficial continuam acessíveis.
            </Card>}
          {show("upcoming") && <BoardSection title="Próximas partidas" eyebrow="Agenda cronológica"
            items={visibleUpcoming} total={upcoming.length} tz={tz} insights={insightByMatchId} odds={oddsByMatch} insightLoading={dossierQuery.isPending}
            analyses={catalogAnalyses} researchLoading={extraResearchQuery.isPending}
            researchError={extraResearchQuery.isError}
            empty="Nenhuma partida futura registrada." />}
          {show("upcoming") && upcoming.length>24&&<button type="button" onClick={()=>setShowAllUpcoming(v=>!v)}
            className="rounded-md border px-3 py-2 text-xs font-semibold hover:bg-accent">
            {showAllUpcoming?"Mostrar menos":"Mostrar todas as "+upcoming.length+" partidas"}
          </button>}
        </div>

        <div className="min-w-0 space-y-8">
          <section>
            <details className="group">
            <summary className="cursor-pointer list-none">
              <SectionTitle eyebrow="Fontes · toque para abrir" title="Qualidade e disponibilidade dos dados" />
            </summary>
            <Card className="divide-y">
              {sources.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{s.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {s.id==="firecrawl"?"Último webhook autenticado: ":"Última atualização: "}
                      {s.last_sync_at ? formatDateTime(s.last_sync_at, tz) : "nunca"}
                    </p>
                    {s.id==="firecrawl" && s.status==="connected" && (
                      <p className="mt-1 text-[10px] leading-4 text-muted-foreground">
                        Monitor conectado; rankings usam fontes separadas.
                      </p>
                    )}
                  </div>
                  {s.id==="firecrawl" && s.status==="connected"
                    ? <Badge variant="success">Webhook autenticado</Badge>
                    : <SourceStatusBadge status={s.status} />}
                </div>
              ))}
            </Card>
            </details>
          </section>

          <section>
            <SectionTitle eyebrow="Classificações" title="HLTV World e Valve VRS" />
            <Card className="space-y-2 p-4">
              <p className="text-xs leading-5 text-muted-foreground">
                Rankings Mundial e Valve VRS usam CitoAPI e, quando necessário,
                uma edição oficial datada da Valve. O monitor Firecrawl é uma
                integração independente; webhook autenticado não significa
                importação dos dados da HLTV.
              </p>
              <Link to="/ranking" className="text-sm font-semibold text-primary hover:underline">
                Abrir rankings mundiais
              </Link>
            </Card>
          </section>

          <section>
            <SectionTitle eyebrow="Modelo" title="Últimas análises" />
            {predictions.length === 0 ? (
              <EmptyState title="Nenhuma previsão registrada" description="As avaliações exploratórias dos três bots estão nos cards e detalhes dos jogos com mercado. Somente previsões registradas antes do início aparecem neste histórico." />
            ) : (
              <Card className="divide-y">
                {predictions.slice(0, 5).map((p) => (
                  <Link key={p.id} to="/partidas/$matchId" params={{ matchId: p.match_id }} className="block p-4 text-sm hover:bg-accent">
                    {formatDateTime(p.created_at, tz)} · modelo {p.model_version_id}
                  </Link>
                ))}
              </Card>
            )}
          </section>

          <section>
            <SectionTitle eyebrow="Avaliação" title="Resultados anteriores do modelo" />
            {backtests.length === 0 ? (
              <EmptyState title="Sem avaliações" description="Brier Score, Log Loss e taxa de acerto aparecem após previsões serem comparadas com resultados reais." />
            ) : (
              <Link to="/historico" className="text-sm text-primary">Ver histórico completo</Link>
            )}
          </section>
        </div>
      </div>
    </AppShell>
  );
}

function Stat({ icon, label, value, live }: { icon: ReactNode; label: string; value: number | string; live?: boolean }) {
  return (
    <Card className="flex items-center gap-3 border-border/70 bg-background/70 p-3 backdrop-blur">
      <div className={"flex size-9 shrink-0 items-center justify-center rounded-md [&_svg]:size-4 " + (live ? "bg-destructive/15 text-destructive" : "bg-primary/15 text-primary")}>{icon}</div>
      <div className="min-w-0">
        <p className="tabular font-mono text-xl font-semibold leading-tight">{value}</p>
        <p className="truncate text-[11px] text-muted-foreground">{label}</p>
      </div>
    </Card>
  );
}

function ChipGroup<T extends string>({ label, value, onChange, options }: {
  label: string; value: T; onChange: (v: T) => void; options: { value: T; label: string }[];
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1">
      <span className="mr-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{label}</span>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}
          className={"rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors " + (value === o.value
            ? "border-primary/70 bg-primary/15 text-primary" : "border-border/70 text-muted-foreground hover:border-border hover:text-foreground")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function MatchSection({ title, eyebrow, items, tz, empty, insights, odds, insightLoading }: { title: string; eyebrow: string; items: MatchRow[]; tz: string; empty: string; insights:Map<string,PregameInsight>; odds:Record<string,QuoteResult>; insightLoading?: boolean }) {
  return (
    <section>
      <SectionTitle eyebrow={eyebrow} title={title} right={<span className="tabular text-xs text-muted-foreground">{items.length}</span>} />
      {items.length === 0 ? (
        <EmptyState title={empty} />
      ) : (
        <div className="grid grid-cols-1 auto-rows-fr gap-3 sm:grid-cols-2 2xl:grid-cols-3">
          {items.map((m) => (
            <MatchCard key={m.id} match={m} tz={tz} insight={insights.get(m.id)} quote={odds[m.id]} insightLoading={insightLoading} />
          ))}
        </div>
      )}
    </section>
  );
}

function BoardSection({ title, eyebrow, icon, items, total, tz, empty, insights, odds, analyses, researchLoading, researchError, highlight, insightLoading }: {
  insightLoading?: boolean;
  highlight?: boolean | undefined;
  title: string; eyebrow: string; icon?: ReactNode; items: BoardItem[]; total?: number; tz: string; empty: string;
  insights: Map<string, PregameInsight>; odds: Record<string, QuoteResult>;
  analyses: Record<string, CatalogGameAnalysis>; researchLoading: boolean; researchError: boolean;
}) {
  return (
    <section>
      <SectionTitle eyebrow={eyebrow} title={<span className="inline-flex items-center gap-2">{icon}{title}</span>}
        right={<span className="tabular text-xs text-muted-foreground">{total ?? items.length}</span>} />
      {items.length === 0 ? (
        <EmptyState title={empty} />
      ) : (
        <div className="grid grid-cols-1 auto-rows-fr gap-3 sm:grid-cols-2 2xl:grid-cols-3">
          {items.map((i) => i.kind === "fixture" ? (
            <MatchCard key={i.key} match={i.match} tz={tz} insight={insights.get(i.match.id)} quote={odds[i.match.id]} highlight={highlight} insightLoading={insightLoading} />
          ) : (
            <CatalogMatchCard key={i.key} game={i.game} report={analyses[i.game.marketId]}
              loading={researchLoading} researchError={researchError} tz={tz} />
          ))}
        </div>
      )}
    </section>
  );
}
