import { botPickVisual, unifiedPickVisual } from "@/lib/bot-pick-presentation";
import { BOT_PICKS_PAUSED } from "@/lib/bot-pause";
import { fallbackPickSampleOk } from "@/lib/engine/sample-gate";
import { MarketRealityBanner } from "@/components/market-reality-banner";
import { LineOpenContext, useLineOpenings } from "@/lib/use-line-openings";
import { orientLineOpen } from "@/lib/line-open";
import { mlPickView } from "@/lib/engine/ml-pick";
import { ensemblePickView } from "@/lib/engine/ensemble-pick";
import { pregamePickEligible as pickEligibleForHighlight } from "@/lib/schedule-board";
import { pickDisplay } from "@/lib/pick-display";
import { memo, startTransition, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Timer } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { keepPreviousData, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { boardInsightsNow } from "@/lib/recorded-insights";
import { useProgressiveRows } from "@/lib/progressive-rows";
import { firstPageLoad } from "@/lib/first-paint/holder";
import { perTickCache } from "@/lib/per-tick-cache";
import { mergePickMemory } from "@/lib/pick-memory";
import { AppShell, PageHeader } from "@/components/app-shell";
import { EmptyState, NoticeBar } from "@/components/status";
import { BoardMatchCard as MatchCard } from "@/components/match-card";
import { useMyArenaPickNames } from "@/lib/use-my-arena-picks";
import type { LineOpen } from "@/lib/line-open";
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
  openOpinionsQuery,
  recentlyClosedMatchesQuery,
  type ClosedMatchRow,
  type MatchRow,
} from "@/lib/queries";
import { DEFAULT_TZ, dayKey, formatDateTime, formatKickoffShort } from "@/lib/format";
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
  CalendarClock,
  ChevronRight,
  CircleCheck,
  Radio,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { TeamLogo } from "@/components/pick-card";
import { ArenaRail, RewardsRail } from "@/components/painel-rail";
import { HighlightsCard, PainelOverview, ValveTopCard } from "@/components/painel-overview";
import {
  marketCell,
  matchesBoardSearch,
  pickValueView,
  sectionShown,
  STATUS_FILTER_LABEL,
  type BoardStatusFilter,
} from "@/lib/board-view";
import { friendlyErrorMessage } from "@/lib/friendly-error";

// These are presentation-only components. The public re-export preserves route/test imports.
import { ChipGroup, MatchSection, UpcomingSchedule, ClosedList } from "./painel-board-sections";
export { UpcomingSchedule } from "./painel-board-sections";

/**
 * The Painel page. It lives outside the route file (performance v2, 2026-11-10) so the server
 * can render this same component, with the visitor's own RLS reads, as the first paint of
 * /painel (`lib/first-paint`); the route file only wires it.
 */
export function DashboardLoadError({ error, reset }: { error: unknown; reset: () => void }) {
  return (
    <AppShell>
      <PageHeader eyebrow="Visão geral" title="Painel" />
      <EmptyState
        title="Não foi possível carregar as partidas"
        description={
          friendlyErrorMessage(error) + " Nada foi estimado."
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
  );
}

export function DashboardPending() {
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

export type BoardItem = { key: string; at: number; market: boolean } & (
  { kind: "fixture"; match: MatchRow } | { kind: "catalog"; game: PolymarketCatalogGame }
);

// The schedule-board rules, asked once per fixture per board tick instead of two or three times
// on every render (lib/per-tick-cache.ts). Same rules, same answers.
const visibleAt = perTickCache((m: MatchRow, at: number) => visibleOnMatchBoard(m, at));
const bucketAt = perTickCache((m: MatchRow, at: number) => boardBucket(m, at));

// Sections that take nothing from the board's data: the board re-renders on every answer
// (the odds stream alone, once per second) and must not re-render them (performance v2).
const RealityBanner = memo(MarketRealityBanner);
const ValveTop = memo(ValveTopCard);
const Rewards = memo(RewardsRail);
const ArenaSide = memo(ArenaRail);

export function Dashboard() {
  const { data: matches } = useSuspenseQuery(matchesQuery);
  const { data: sources } = useSuspenseQuery(dataSourcesQuery);
  const { data: me } = useQuery(currentUserQuery);
  const { data: recentlyClosed } = useQuery(recentlyClosedMatchesQuery);
  // Picks already in the ledger (one RLS read, also part of the server-rendered first paint).
  const { data: openOpinions } = useQuery(openOpinionsQuery);
  const tz = me?.profile?.timezone ?? DEFAULT_TZ;
  const liveStatus = useLiveStatus(Boolean(me?.isAdmin));
  // The cards are memoised, so their time-based labels (status, "started", eligibility) are
  // refreshed by this counter: every 15 s, the cadence at which the board reclassifies fixtures,
  // as a transition (60 rows re-rendered in slices). It carries no data.
  const [cardClock, setCardClock] = useState(0);
  useEffect(() => {
    const id = setInterval(() => startTransition(() => setCardClock((c) => c + 1)), 15_000);
    return () => clearInterval(id);
  }, []);
  // The member's own Arena picks, read once for the whole list.
  const myArenaPicks = useMyArenaPickNames();

  const [tournament, setTournament] = useState("all");
  const [format, setFormat] = useState("all");
  const [team, setTeam] = useState("");
  const [statusFilter, setStatusFilter] = useState<BoardStatusFilter>("all");
  const [date, setDate] = useState("");
  const [marketOnly, setMarketOnly] = useState(false);
  // User's odds window for the bot's pick (display filter only; never picks a side).
  const [oddsWindowOnly, setOddsWindowOnly] = useState(false);
  const [highOnly, setHighOnly] = useState(false);
  const [mlOnly, setMlOnly] = useState(false);
  // Tournament tier (PandaScore s/a/b/c/d) and "only tournaments playing now".
  const [tierF, setTierF] = useState<"all" | "s" | "a" | "b" | "c" | "d">("all");
  const [ongoingOnly, setOngoingOnly] = useState(false);
  const [showAllUpcoming, setShowAllUpcoming] = useState(false);
  const [closedView, setClosedView] = useState(false);
  // Upcoming picks are what you can still act on (designer review 2026-11-09).
  const [view, setView] = useState<"live" | "upcoming">("upcoming");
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
  // Tournaments with a live game right now (for "campeonatos rolando").
  const liveTournaments = new Set(
    matches.filter((m) => visibleAt(m, now) && bucketAt(m, now) === "live" && m.tournament?.name)
      .map((m) => tournamentNameKey(m.tournament!.name)),
  );
  const baseFiltered = matches.filter((m) => {
    if (!visibleAt(m, now)) return false;
    if (tierF !== "all" && ((m.tournament as { tier?: string | null } | null)?.tier ?? "").toLowerCase() !== tierF) return false;
    if (ongoingOnly && (!m.tournament?.name || !liveTournaments.has(tournamentNameKey(m.tournament.name)))) return false;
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

  const baseBucket = new Map(baseFiltered.map((m) => [m.id, bucketAt(m, now)]));
  // Pregame pick for every confirmed upcoming/live fixture, NOT only those
  // with a market: odds are a comparison, never a precondition of analysis.
  const eligibleIds = baseFiltered
    .filter(
      (m) =>
        m.team1_id &&
        m.team2_id &&
        ["live", "soon", "awaiting", "upcoming", "verifying"].includes(baseBucket.get(m.id) ?? ""),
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
      // One failed group (e.g. a 502 on 1 of 3) must not blank every pick: keep the
      // groups that answered and fail only when all of them fail (designer review).
      const settled = await Promise.allSettled(
        groups.map((matchIds) => fetchDossiers({ data: { matchIds } })),
      );
      const results = settled.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
      if (!results.length && settled.length) throw (settled[0] as PromiseRejectedResult).reason;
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
    retry: 1,
    retryDelay: 2000,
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
    // Until its dossier arrives, a fixture shows the pick already recorded in the ledger: the same
    // frozen row the dossier carries, through the same rendering (recorded-insights.ts, R18).
    return boardInsightsNow(matches, openOpinions, insightMemory.current);
  }, [dossierQuery.data, eligibleKey, matches, openOpinions]);
  // "Palpites com odd 1,60–2,20": the fixture's ONE shown pick, derived exactly like the
  // card (bot > ML > ensemble, with the sample gate), and the verified market odd of that
  // same team. Display filter only (designer review 2026-11-09).
  const shownPickSide = (m: MatchRow): "team1" | "team2" | null => {
    const ins = insightByMatchId.get(m.id);
    if (!ins) return null;
    const t1 = m.team1?.name ?? "?", t2 = m.team2?.name ?? "?";
    const okSample = fallbackPickSampleOk(ins.form1, ins.form2);
    const v = unifiedPickVisual(botPickVisual({ insight: ins, team1: t1, team2: t2, live: false, eligible: true }), mlPickView(ins.mlForecast, t1, t2, okSample),
      ensemblePickView(ins.ensembleP1, t1, t2, ins.agreementGate?.removed === true, okSample));
    return !v ? null : v.name === t1 ? "team1" : v.name === t2 ? "team2" : null;
  };
  const oddsWindowOk = (m: MatchRow) => {
    const side = shownPickSide(m);
    const cell = marketCell(oddsByMatch[m.id], m.id, now);
    if (!side || cell.kind !== "odds") return false;
    const odd = side === "team1" ? cell.odds1 : cell.odds2;
    return odd >= 1.6 && odd <= 2.2;
  };
  const filtered = oddsWindowOnly ? baseFiltered.filter(oddsWindowOk) : baseFiltered;
  const preferred = readMatchPreferences(me?.profile?.preferences);
  const favorites = filtered.filter(
    (m) =>
      preferred.favoriteMatchIds.includes(m.id) ||
      (m.team1_id !== null && preferred.favoriteTeamIds.includes(m.team1_id)) ||
      (m.team2_id !== null && preferred.favoriteTeamIds.includes(m.team2_id)),
  );
  const bucket = new Map(filtered.map((m) => [m.id, bucketAt(m, now)]));
  const live = filtered.filter((m) => bucket.get(m.id) === "live");
  const verifying = filtered.filter((m) => bucket.get(m.id) === "verifying");

  // Polymarket catalog entries without any local fixture (teams + tournament +
  // tolerant time). Only series-winner markets reach the catalog.
  // Closed fixtures count too: a finished game's market must not linger.
  // Which catalog games repeat a local fixture is recomputed only when the fixtures, the
  // catalog or the 15-s board clock change, not on every render (it compares every market with
  // every fixture; the odds stream re-renders the board once per second; performance v2).
  const catalogGames = catalogQuery.data?.games;
  const catalogDuplicates = useMemo(() => {
    const at = tick ?? Date.now();
    const localKeys = catalogDedupeKeys(
      matches.filter((m) => visibleOnMatchBoard(m, at)),
      recentlyClosed ?? [],
    );
    return new Set((catalogGames ?? []).filter((g) => duplicatesFixture(
      { team1: g.team1, team2: g.team2, kickoff: g.gameStartTime, tournament: g.tournament },
      localKeys,
    )).map((g) => g.marketId));
  }, [matches, recentlyClosed, catalogGames, tick]);
  const knownMarkets = new Set(Object.values(oddsByMatch).map((q) => q.marketId));
  const catalogOnly = (catalogGames ?? []).filter((g) => {
    if (knownMarkets.has(g.marketId)) return false;
    if (oddsWindowOnly || tierF !== "all" || ongoingOnly) return false;
    if (catalogDuplicates.has(g.marketId)) return false;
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
    oddsWindowOnly ||
    tierF !== "all" ||
    ongoingOnly ||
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
    setOddsWindowOnly(false);
    setTierF("all");
    setOngoingOnly(false);
    setTournament("all");
    setFormat("all");
    setStatusFilter("all");
  };

  const connected = sources.filter((s) => s.status === "connected");
  const noSource = connected.length === 0;

  const closedRows = (recentlyClosed ?? []).filter((m) => {
    if (format !== "all" && m.format !== format) return false;
    if (tierF !== "all" && (((m as { tournament?: { tier?: string | null } | null }).tournament?.tier) ?? "").toLowerCase() !== tierF) return false;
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
  // Three views: live (big HUD cards), upcoming (day-grouped schedule), closed.
  const scheduleAll = [...soon, ...verifying.map(fixtureItem), ...upcoming].sort(byKickoff);
  // Opening lines (display-only line-move chip) of the fixtures that have a market now.
  const lineOpenings = useLineOpenings(scheduleAll.flatMap((i) => (i.kind === "fixture" && oddsByMatch[i.match.id] ? [i.match.id] : [])));
  // One pick per fixture (bot first, else ML), strongest of the next 24h, for the overview.
  const highlights = scheduleAll.flatMap((i) => {
    if (i.kind !== "fixture") return [];
    const m = i.match, ins = insightByMatchId.get(m.id);
    const kick = m.scheduled_at ? Date.parse(m.scheduled_at) : NaN;
    if (!ins || !Number.isFinite(kick) || kick > now + 24 * 3600_000 || !pickEligibleForHighlight(m, now)) return [];
    const t1 = m.team1?.name ?? "?", t2 = m.team2?.name ?? "?";
    const okSample = fallbackPickSampleOk(ins.form1, ins.form2);
    const v = unifiedPickVisual(botPickVisual({ insight: ins, team1: t1, team2: t2, live: false, eligible: true }), mlPickView(ins.mlForecast, t1, t2, okSample),
      ensemblePickView(ins.ensembleP1, t1, t2, ins.agreementGate?.removed === true, okSample));
    if (!v || v.percent === null) return [];
    const cell = marketCell(oddsByMatch[m.id], m.id, now);
    const odd = cell.kind === "odds" ? (v.name === t1 ? cell.odds1 : cell.odds2) : null;
    // Only picks with a real odd of the chosen side are highlighted (owner, 2026-11-13).
    if (odd === null || !(odd > 1)) return [];
    // Same value reading as the card and the match page (pickValueView), never an ad-hoc % × odd.
    const value = pickValueView(ins, oddsByMatch[m.id], m.id, now, orientLineOpen(lineOpenings[m.id], m.team1_id, m.team2_id));
    return [{ matchId: m.id, when: formatKickoffShort(m.scheduled_at, now, tz), pick: v.name,
      opponent: v.name === t1 ? t2 : t1, percent: v.percent, kind: v.kind === "frozen" ? "validated" : v.kind, tournament: (m as any).tournament?.name ?? null, odd, value }];
  }).sort((a, b) => (b.percent ?? 0) - (a.percent ?? 0)).slice(0, 6);
  const scheduleItems = scheduleAll;
  // What fans out to every row of the lists (dossiers, quotes, Arena picks, opening lines)
  // reaches them as ONE deferred value: an answer that touches all 60 rows is rendered in a
  // transition, in slices, instead of one 150-200 ms task per answer on a phone (performance v2,
  // 2026-11-10; the odds stream alone does this once per second). The highlights above the
  // list keep reading the immediate values.
  const dossiersLoading = dossierQuery.isLoading;
  const rowData = useDeferredValue(useMemo(() => ({
    insights: insightByMatchId, odds: oddsByMatch, insightLoading: dossiersLoading,
    myPicks: myArenaPicks, lineOpen: lineOpenings,
  }), [insightByMatchId, oddsByMatch, dossiersLoading, myArenaPicks, lineOpenings]));
  const sectionProps = { tz, ...rowData, clock: cardClock };
  const boardProps = {
    ...sectionProps,
    analyses: catalogAnalyses,
    researchLoading: extraResearchQuery.isPending,
    researchError: extraResearchQuery.isError,
  };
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
    <LineOpenContext.Provider value={lineOpenings}>
    <AppShell wide>
      <div className="space-y-5">
        <section aria-label="O que o 7x está fazendo" className="relative overflow-hidden rounded-2xl border border-border bg-card p-5 sm:p-7">
          <div className="pointer-events-none absolute right-0 top-0 h-24 w-48 bg-gradient-to-bl from-red-500/[0.09] to-transparent" />
          <div className="relative flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-[0.15em] text-primary">7x Intelligence / Central do bot</p>
              <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">Entenda o que o bot está fazendo</h1>
              {BOT_PICKS_PAUSED ? (
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  <b className="text-amber-300">O bot de palpites está pausado desde 23/11.</b> Ele não registra
                  palpites novos; os já registrados continuam valendo, são conferidos pelo resultado oficial e
                  aparecem no WinRate e no histórico. A agenda abaixo segue atualizada.
                </p>
              ) : (
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  O bot analisa partidas antes do início. Quando encontra dados suficientes, mostra uma
                  previsão; quando não encontra, pode ficar sem palpite. O preço da Polymarket é apenas
                  uma comparação, não é o que determina o time escolhido.
                </p>
              )}
            </div>
            <span role="status" className={`rounded-full border px-3 py-2 text-xs font-semibold ${noSource || dossierQuery.isError
              ? "border-amber-500/30 bg-amber-500/10 text-amber-200"
              : dossierQuery.isFetching ? "border-border bg-muted text-muted-foreground"
              : "border-emerald-500/25 bg-emerald-500/10 text-emerald-300"}`}>
              {noSource ? "Fonte sem conexão" : dossierQuery.isError ? "Previsões indisponíveis"
                : dossierQuery.isFetching ? "Atualizando análises" : "Dados de análises carregados"}
            </span>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {([
              ["Ao vivo", live.length, "Partidas confirmadas em andamento"],
              ["Próximas", scheduleItems.length, "Jogos na agenda consultada"],
              ["Palpites em destaque", highlights.length, "Leituras mais fortes exibidas"],
              ["Fontes conectadas", connected.length, "Conexões informadas pela plataforma"],
            ] as const).map(([label, value, help]) => (
              <div key={label} className="min-w-0 rounded-xl border border-border/70 bg-background/60 p-3.5" title={help}>
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className="mt-1 text-2xl font-bold tabular-nums">{value.toLocaleString("pt-BR")}</p>
                <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{help}</p>
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
            <span><span className="font-semibold text-foreground">1.</span> Escolha uma partida</span>
            <span><span className="font-semibold text-foreground">2.</span> Confira a previsão ou abstenção</span>
            <span><span className="font-semibold text-foreground">3.</span> Compare as odds e leia os motivos</span>
          </div>
        </section>
        <HighlightsCard items={highlights} state={dossierQuery.isLoading ? "loading" : dossierQuery.isError ? "error" : "ready"} />
        <details className="rounded-xl border border-border/70 bg-card/70 p-4">
          <summary className="cursor-pointer text-sm font-semibold">Ver WinRate, histórico e rankings detalhados</summary>
          <p className="mt-2 text-xs text-muted-foreground">Estatísticas de palpites já registrados e resolvidos; não indicam garantia de acerto futuro.</p>
          <div className="mt-4">
            <PainelOverview liveCount={live.length} upcomingCount={scheduleItems.length} highlights={[]}
              highlightsState={dossierQuery.isLoading ? "loading" : dossierQuery.isError ? "error" : "ready"} />
            <ValveTop />
          </div>
        </details>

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
        <p className="mb-2 flex flex-wrap items-center gap-2 text-xs text-warning">
          Não foi possível atualizar os palpites nesta consulta. O placar e a agenda continuam
          disponíveis.
          <button type="button" onClick={() => void dossierQuery.refetch()} disabled={dossierQuery.isFetching}
            className="min-h-11 rounded-md border border-warning/40 px-3 font-semibold hover:bg-warning/10 disabled:opacity-60 sm:min-h-8">
            {dossierQuery.isFetching ? "Tentando…" : "Tentar de novo"}
          </button>
        </p>
      )}
      {noSource && (
        <div className="mb-4">
          <NoticeBar tone="warning">
            Nenhuma fonte de dados está conectada. Partidas, estatísticas e previsões aparecem aqui
            assim que uma fonte autorizada for configurada.{" "}
            {me?.canAdministrate && (
              <Link
                to="/admin"
                className="font-medium text-primary underline underline-offset-4"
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
              <ChipGroup
                label="Tier"
                value={tierF}
                onChange={(v) => setTierF(v as typeof tierF)}
                options={[
                  { value: "all", label: "Todos" },
                  { value: "s", label: "Tier S" },
                  { value: "a", label: "Tier 1" },
                  { value: "b", label: "Tier 2" },
                  { value: "c", label: "Tier 3" },
                  { value: "d", label: "Tier D" },
                ]}
              />
              {!closedView && (
                <button
                  type="button"
                  onClick={() => setOngoingOnly((v) => !v)}
                  aria-pressed={ongoingOnly}
                  title="Mostra só jogos de campeonatos que têm partida ao vivo agora."
                  className={
                    "rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors " +
                    (ongoingOnly
                      ? "border-success bg-success/20 text-success"
                      : "border-border/70 text-muted-foreground hover:text-foreground")
                  }
                >
                  ● Campeonatos rolando agora{liveTournaments.size ? ` (${liveTournaments.size})` : ""}
                </button>
              )}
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
              {!closedView && (
                <button
                  type="button"
                  onClick={() => setOddsWindowOnly((v) => !v)}
                  aria-pressed={oddsWindowOnly}
                  title="Mostra só jogos em que o 7x já tem palpite e a odd do time escolhido no Polymarket está entre 1,60 e 2,20. A odd não escolhe o time."
                  className={
                    "rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors " +
                    (oddsWindowOnly
                      ? "border-sky-400 bg-sky-500/20 text-sky-200"
                      : "border-border/70 text-muted-foreground hover:text-foreground")
                  }
                >
                  Palpites com odd 1,60–2,20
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

      <div className="min-w-0">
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
            <summary className="min-h-11 cursor-pointer select-none py-3 font-medium text-foreground/80 sm:min-h-0 sm:py-0">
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

        <details className="mt-5 rounded-xl border border-border/70 bg-card/60 p-4">
          <summary className="cursor-pointer text-sm font-semibold">Arena e recompensas (opcional)</summary>
          <div className="mt-4 grid gap-4 lg:grid-cols-2"><Rewards /><ArenaSide /></div>
        </details>
      </div>
      </div>
    </AppShell>
    </LineOpenContext.Provider>
  );
}

