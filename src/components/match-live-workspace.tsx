import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { fallbackPickSampleOk } from "@/lib/engine/sample-gate";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity, CalendarClock, CheckCircle2, CirclePlay, Clock3, ExternalLink, Info,
  ChevronDown, ChevronUp, Link2, LoaderCircle, Map as MapIcon, Radio, RefreshCw, ShieldCheck, Swords, Trophy, Users, Video,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState } from "@/components/status";
import { getOfficialMatchStreams } from "@/lib/streams.functions";
import { getPandascoreMatchContext } from "@/lib/match-context.functions";
import { getTwitchParentDomains, parseOfficialStream } from "@/lib/streams";
import {
  matchMapsQuery, recentFinishedMatchesQuery,
  teamStatisticsQuery, predictionsQuery, type MatchRow,
} from "@/lib/queries";
import { formatDateTime, formatPct } from "@/lib/format";
import { useMatchFavorites } from "@/lib/use-favorites";
import { currentUserQuery } from "@/lib/queries";
import { getMatchElo } from "@/lib/match-elo.functions";
import { teamSeriesHistory, recordOf, headToHeadSeries, historyAnchor } from "@/lib/engine/team-history";
import { coldStartElo, type ColdStartResult } from "@/lib/engine/cold-start";
import { eloProbability, ELO_INITIAL } from "@/lib/engine/elo";
import { probabilitiesOnFixtureSlots } from "@/lib/engine/forecast-integrity";
import { pregamePickEligible } from "@/lib/schedule-board";
import { MapOutlookPanel } from "@/components/map-outlook-panel";
import { pickClasses } from "@/components/pick-card";
import type { PregameInsight } from "@/lib/engine/pregame";
import { CitoTestPanel } from "@/components/cito-test-panel";
import { MatchLiveStatus } from "@/components/match-live-status";
import { matchHeading } from "@/lib/match-heading";
import { displayMatchStatus, matchSeriesScore } from "@/lib/match-status";
import { projectSeriesFromConfirmedMaps } from "@/lib/engine/maps";
import { getMatchNews, getPregameInsights } from "@/lib/pregame-insights.functions";
import { newsForDossier } from "@/lib/engine/team-news";
import { PregameInsightPanel } from "@/components/pregame-insight";
import { pickPendingText } from "@/components/match-card";
import { FactSource } from "@/components/fact-source";
import { matchSummaryFacts } from "@/lib/dossier-facts";
import { ledgerPickDisplay, pickDisplay } from "@/lib/pick-display";
import { botPickVisual, ledgerPickVisual, unifiedPickVisual, type BotPickVisual } from "@/lib/bot-pick-presentation";
import { isClosedFixture, useClosedMatchPick, useRecordedOpenLedger, type ClosedMatchPick } from "@/lib/closed-match-pick";
import { withLedgerPick } from "@/lib/recorded-insights";
import { mlPickView } from "@/lib/engine/ml-pick";
import { ensemblePickView } from "@/lib/engine/ensemble-pick";
import { WhyPickPanel } from "@/components/why-pick-panel";
import { BotPickSignal, pendingFallback } from "@/components/bot-pick-signal";
import { formatDecimalOdds, marketCell, pickValueView, type PickOddsView } from "@/lib/board-view";
import { ValueBadge } from "@/components/match-row";
import { useLineOpenings } from "@/lib/use-line-openings";
import { orientLineOpen } from "@/lib/line-open";
import { EvidenceBars, EVIDENCE_TEXT } from "@/components/evidence-bars";
import { PolymarketMatchOddsView } from "@/components/polymarket-odds";
import { usePolymarketLiveQuotes } from "@/lib/polymarket/use-live-odds";
import { MarketAnalysisPanel } from "@/components/market-analysis-panel";

import { orderLineupsForMatch, type ConfirmedLiveLineups } from "@/lib/live-lineup";
import { friendlyErrorMessage } from "@/lib/friendly-error";

type Match = MatchRow;
type Team = NonNullable<Match["team1"]>;
type HistoricGame = Pick<Match, "id" | "scheduled_at" | "team1_id" | "team2_id" | "team1_score" | "team2_score"> & {
  team1?: { name: string; logo_url?: string | null } | null;
  team2?: { name: string; logo_url?: string | null } | null;
  source_url?: string | null;
  format?: string | null;
  tournament?: { name: string } | null;
};

const statusLabel: Record<string, string> = {
  live: "AO VIVO", upcoming: "AGENDADA", finished: "ENCERRADA",
  cancelled: "CANCELADA", postponed: "ADIADA",
};

const escLabel = (text: string | null | undefined) => text ?? "Não informado";

function TeamMark({ team, size = "large" }: { team: Team | null; size?: "large" | "small" }) {
  const logo = team?.logo_url && /^https:\/\//i.test(team.logo_url) ? team.logo_url : null;
  return (
    <div className={size === "large"
      ? "flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-background/60 p-2 sm:size-16"
      : "flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-background/60 p-1.5"}>
      {logo ? <img src={logo} alt={team?.name ?? "Equipe"} className="size-full object-contain" loading="lazy" />
        : <ShieldCheck className="size-5 text-muted-foreground" aria-hidden="true" />}
    </div>
  );
}

function PlayerPortrait({name,url}:{name:string;url:string|null}) {
  const [failed,setFailed]=useState(false);
  return <span className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border/70 bg-muted text-[11px] font-semibold text-muted-foreground">
    {url&&!failed
      ? <img src={url} alt={name} loading="lazy" referrerPolicy="no-referrer"
          className="size-full object-cover" onError={()=>setFailed(true)}/>
      : name.slice(0,2).toUpperCase()}
  </span>;
}

function SectionCard({ title, eyebrow, children, icon }: {
  title: string; eyebrow?: string; children: ReactNode; icon?: ReactNode;
}) {
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b bg-muted/15 px-3 py-2">
        <div className="flex items-center gap-2">
          {icon && <span className="text-primary">{icon}</span>}
          <div>
            {eyebrow && <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">{eyebrow}</p>}
            <h3 className="text-sm font-semibold">{title}</h3>
          </div>
        </div>
      </div>
      <div className="p-3">{children}</div>
    </Card>
  );
}

function Placeholder({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed bg-background/25 px-3 py-4 text-center">
      <Info className="size-5 text-muted-foreground" />
      <p className="text-sm font-semibold">{title}</p>
      <p className="max-w-xs text-xs leading-5 text-muted-foreground">{detail}</p>
    </div>
  );
}

function TeamHistory({ label, teamId, games, before, tz, compact = false }: {
  label: string; teamId: string | null; games: HistoricGame[]; before: string | null; tz: string; compact?: boolean;
}) {
  const [showTen, setShowTen] = useState(false);
  const all = useMemo(() => teamSeriesHistory(games, teamId, before, 10), [games, teamId, before]);
  const items = showTen ? all : all.slice(0, 5);
  const rec = recordOf(all.slice(0, 5));
  return (
    <div className="space-y-1.5 py-2">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 truncate text-xs font-semibold" title={label}>{label}</span>
        {all.length ? (
          <div className="flex shrink-0 items-center gap-1" role="list" aria-label={"Últimas séries de " + label}>
            {all.slice(0, 5).map((r) => {
              const text = (r.result === "W" ? "Vitória sobre " : "Derrota para ") + (r.opponentName ?? "adversário não registrado") +
                " · " + r.scoreFor + "-" + r.scoreAgainst + (r.format ? " · " + r.format : "") +
                (r.tournament ? " · " + r.tournament : "") + " · " + formatDateTime(r.scheduledAt, tz);
              return <span key={r.id} role="listitem" tabIndex={0} title={text} aria-label={text}
                className={"flex size-6 cursor-help items-center justify-center rounded-full text-[10px] font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary " +
                  (r.result === "W" ? "bg-success/20 text-success" : "bg-destructive/20 text-destructive")}>
                {r.result === "W" ? "V" : "D"}</span>;
            })}
            <span className="ml-1 text-[10px] tabular-nums text-muted-foreground">{rec.wins}V-{rec.losses}D</span>
          </div>
        ) : <span className="text-[11px] text-muted-foreground">Sem séries encerradas registradas</span>}
      </div>
      {!compact && items.length > 0 && <ul className="space-y-1">
        {items.map((r) => (
          <li key={r.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-md bg-muted/15 px-2 py-1.5 text-[11px]">
            <span className={"w-14 font-semibold " + (r.result === "W" ? "text-success" : "text-destructive")}>
              {r.result === "W" ? "Vitória" : "Derrota"}</span>
            <span className="min-w-0">
              <span className="block truncate font-medium">
                {r.opponentName ? (r.result === "W" ? "Ganhou de " : "Perdeu para ") + r.opponentName : "Adversário não registrado"}
              </span>
              <span className="block truncate text-[10px] text-muted-foreground">
                {formatDateTime(r.scheduledAt, tz)}{r.tournament ? " · " + r.tournament : ""}
              </span>
            </span>
            <span className="text-right font-mono font-bold tabular-nums">
              {r.scoreFor}-{r.scoreAgainst}<span className="ml-1 font-sans text-[9px] font-normal text-muted-foreground">{r.format ?? ""}</span>
            </span>
          </li>
        ))}
      </ul>}
      {!compact && all.length > 5 && <button type="button" onClick={() => setShowTen((v) => !v)}
        className="inline-flex min-h-11 items-center text-[11px] font-semibold text-primary hover:underline sm:min-h-0">
        {showTen ? "Mostrar 5 últimas" : "Ver últimas " + all.length}
      </button>}
    </div>
  );
}

function StreamPanel({ matchId, officialUrl }: { matchId: string; officialUrl?: string | null }) {
  const [draftUrl, setDraftUrl] = useState("");
  const streamProvidedRef = useRef<string | null>(null);
  const [activeUrl, setActiveUrl] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [validation, setValidation] = useState<string | null>(null);
  const playerContainerRef = useRef<HTMLDivElement>(null);
  const [playerWidth, setPlayerWidth] = useState<number | null>(null);

  useEffect(() => {
    const element = playerContainerRef.current;
    if (!element) return;
    const updateWidth = () => setPlayerWidth(element.getBoundingClientRect().width);
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const fetchStreams = useServerFn(getOfficialMatchStreams);
  const lookup = useMutation({
    mutationFn: () => fetchStreams({ data: { matchId } }),
    onSuccess: (data) => {
      if (data.streams.length === 0) toast.info(data.note ?? "Nenhuma transmissão encontrada.");
      else toast.success("Transmissão encontrada! Escolha um canal abaixo.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Twitch checks the full iframe ancestry. Lovable's editor can wrap Preview
  // in another iframe hosted on lovable.dev, even if the app itself is lovable.app.
  const twitchParents = typeof window !== "undefined"
    ? getTwitchParentDomains(
        window.location.hostname,
        Array.from((window.location as Location & { ancestorOrigins?: DOMStringList }).ancestorOrigins ?? []),
        window.self !== window.top ? document.referrer : null,
      )
    : [];
  const stream = activeUrl ? parseOfficialStream(activeUrl, twitchParents) : null;
  const tooNarrowForTwitch = stream?.platform === "Twitch" && playerWidth !== null && playerWidth < 400;
  useEffect(()=>{
    if(!officialUrl || streamProvidedRef.current===officialUrl) return;
    if(!parseOfficialStream(officialUrl,twitchParents)) return;
    streamProvidedRef.current=officialUrl;
    setActiveUrl(officialUrl);
    setIsPlaying(true);
  },[officialUrl]);

  const activate = (url: string) => {
    const valid = parseOfficialStream(url, twitchParents);
    if (!valid) {
      setValidation("Cole um link HTTPS válido do YouTube, Twitch ou Kick.");
      return;
    }
    setValidation(null);
    setActiveUrl(valid.watchUrl);
    setIsPlaying(true);
  };

  return (
    <Card className="overflow-hidden border-border/80">
      <div className="flex h-9 items-center justify-between gap-2 border-b bg-muted/10 px-3">
        <span className="flex items-center gap-2 text-xs font-semibold"><Video className="size-3.5 text-primary"/>Transmissão ao vivo</span>
        <span className="text-[10px] text-muted-foreground">Twitch · YouTube · Kick</span>
      </div>
      <div className="p-2">
      <div ref={playerContainerRef} className="overflow-hidden rounded-lg border bg-[#070b10]">
        {isPlaying && stream?.embedUrl && !tooNarrowForTwitch ? (
          <div className="aspect-video min-h-[300px] w-full bg-black">
            <iframe
              key={stream.embedUrl}
              title={"Transmissão " + stream.platform}
              src={stream.embedUrl}
              className="h-full w-full"
              allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
              allowFullScreen
              loading="lazy"
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </div>
        ) : (
          <div className="flex aspect-video min-h-[235px] w-full flex-col items-center justify-center gap-2 px-6 text-center">
            <div className="flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
              <CirclePlay className="size-5" />
            </div>
            <p className="font-semibold">{stream ? "Assista pelo canal oficial" : "Nenhuma transmissão selecionada"}</p>
            <p className="max-w-xs text-xs leading-5 text-muted-foreground">
              {tooNarrowForTwitch
                ? "A Twitch exige um player com pelo menos 400 px de largura. Abra em uma tela maior ou use o link oficial."
                : stream && !stream.embedUrl
                ? "A Twitch exige um domínio HTTPS válido para incorporar. Você ainda pode assistir pelo link oficial."
                : "Busque a transmissão informada pela PandaScore ou cole o link do canal oficial."}
            </p>
          </div>
        )}
      </div>
      {stream && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <Badge variant="info">{stream.platform}</Badge>
          <div className="flex items-center gap-2">
            {isPlaying && <Button size="sm" variant="outline" onClick={() => setIsPlaying(false)}>Parar player</Button>}
            {!isPlaying && stream.embedUrl &&
              <Button size="sm" variant="outline" onClick={() => setIsPlaying(true)}>Reproduzir</Button>}
            <Button size="sm" variant="outline" asChild>
              <a href={stream.watchUrl} rel="noopener noreferrer" target="_blank">
                Abrir oficial <ExternalLink className="ml-1 size-3.5" />
              </a>
            </Button>
          </div>
        </div>
      )}
      <details className="mt-2 rounded-md border border-border/70">
        <summary className="min-h-11 sm:min-h-0 cursor-pointer px-3 py-2 text-[11px] text-muted-foreground hover:text-foreground">Escolher outra transmissão</summary>
        <div className="space-y-2 border-t p-2">
      <Button
        type="button"
        variant="outline"
        className="w-full"
        disabled={lookup.isPending}
        onClick={() => lookup.mutate()}
      >
        {lookup.isPending ? <LoaderCircle className="mr-2 size-4 animate-spin" /> : <RefreshCw className="mr-2 size-4" />}
        Buscar transmissão desta partida
      </Button>
      {lookup.data?.streams.length ? (
        <div className="mt-3 space-y-1.5">
          <p className="text-xs text-muted-foreground">Canais informados pela fonte:</p>
          {lookup.data.streams.map((s) => (
            <button
              key={s.url}
              type="button"
              className="flex w-full items-center justify-between rounded-md border px-3 py-2 text-left text-sm hover:border-primary/60 hover:bg-muted/30"
              onClick={() => activate(s.url)}
            >
              <span className="truncate">{s.platform}{s.language ? " · " + s.language : ""}</span>
              <CirclePlay className="size-4 text-primary" />
            </button>
          ))}
        </div>
      ) : lookup.data?.note && (
        <p className="mt-2 text-xs text-muted-foreground">{lookup.data.note}</p>
      )}
      <form
        className="mt-4 flex flex-col gap-2 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault();
          activate(draftUrl);
        }}
      >
        <Input
          type="url"
          value={draftUrl}
          onChange={(event) => setDraftUrl(event.target.value)}
          placeholder="Link oficial: Twitch, YouTube ou Kick"
          aria-label="Link da transmissão oficial"
          className="min-w-0 sm:flex-1"
        />
        <Button type="submit" size="sm" variant="secondary" disabled={!draftUrl.trim()}>
          <Link2 className="mr-1 size-3.5" /> Assistir
        </Button>
      </form>
      {validation && <p role="alert" className="mt-2 text-xs text-destructive">{validation}</p>}
        </div>
      </details>
      </div>
    </Card>
  );
}

export function MatchLiveWorkspace({ match, tz, showCito = false }: { match: Match; tz: string; showCito?: boolean }) {
  const [citoStream,setCitoStream]=useState<string|null>(null);
  const [citoEvent,setCitoEvent]=useState<{matchId:string;name:string}|null>(null);
  const setLiveEvent=useCallback((name:string)=>setCitoEvent({matchId:match.id,name}),[match.id]);
  const [liveLineups,setLiveLineups]=useState<{matchId:string;lineups:ConfirmedLiveLineups}|null>(null);
  const saveLiveLineups=useCallback((lineups:ConfirmedLiveLineups)=>{
    setLiveLineups({matchId:match.id,lineups});
  },[match.id]);
  const orderedLiveLineups = liveLineups?.matchId===match.id
    ? orderLineupsForMatch(liveLineups.lineups,match.team1?.name??"",match.team2?.name??"")
    : null;
  const favorites = useMatchFavorites();
  // The pre-game reading is frozen at kickoff, so reschedules, the wait for
  // the official start and the live state keep showing it (schedule-board).
  const canPreviewElo=pregamePickEligible(match,Date.now())||match.status==="live";
  // Only this fixture's slice of the exploratory Elo report, built once on the
  // server for everyone (shared cache) instead of 5 REST pages + buildEloReport
  // in the browser (performance review round 2, 2026-11-09). Same numbers.
  const fetchElo = useServerFn(getMatchElo);
  const elo = useQuery({
    queryKey: ["match_elo_v1", match.id, match.team1_id, match.team2_id],
    queryFn: () => fetchElo({ data: { matchId: match.id, team1Id: match.team1_id, team2Id: match.team2_id } }),
    // Shown only before kickoff / live (the "Modelo" tab), like the old report.
    enabled: canPreviewElo,
    staleTime: 5 * 60_000,
    refetchInterval: 10 * 60_000,
    refetchIntervalInBackground: false,
  });
  const eloPrediction = elo.data?.prediction ?? undefined;
  // Ratings as of now (24h embargo) are all pre-kickoff for a future match.
  const eloTeam1 = elo.data?.team1 ?? undefined;
  const eloTeam2 = elo.data?.team2 ?? undefined;
  const coldStart = elo.data && match.team1_id && match.team2_id ? coldStartElo({
    probability1: eloProbability(eloTeam1?.rating ?? ELO_INITIAL, eloTeam2?.rating ?? ELO_INITIAL),
    games1: eloTeam1?.games ?? 0, games2: eloTeam2?.games ?? 0,
    historicalSamples: elo.data.finishedCount,
  }) : null;
  const savedPredictions=useQuery(predictionsQuery);
  const savedPreMatch=savedPredictions.data?.find(p=>p.match_id===match.id && p.is_pre_match);
  // The recorded numbers belong to the snapshot's teams: when the provider
  // swapped the same pair they go under the right names (never recomputed).
  const savedOnSlots=savedPreMatch?probabilitiesOnFixtureSlots(savedPreMatch,match):null;
  // Confirmed reschedules count as upcoming (schedule-board rule); unconfirmed
  // postponements never get a pre-game reading (canPreviewElo above).
  const {query:liveOdds,stream:oddsStream,feedAt:oddsFeedAt}=usePolymarketLiveQuotes();
  const quote=liveOdds.data?.quotes[match.id];
  const oddsUsable=marketCell(quote,match.id,Date.now()).kind==="odds";
  const oddsView=<PolymarketMatchOddsView
    quote={quote} stream={oddsStream} feedAt={oddsFeedAt}
    pending={liveOdds.isPending} error={liveOdds.isError}
    team1={match.team1?.name??"Equipe 1"}
    team2={match.team2?.name??"Equipe 2"} />;
  const requestPregame=useServerFn(getPregameInsights);
  const confirmedPregame=useQuery({
    queryKey:["match_pregame_2026",match.id],
    // Without news: served by the shared dossier caches (memory + pregame_insight_cache),
    // like the Painel. The news context comes from its own request below
    // (performance review round 2, 2026-11-09: includeNews bypassed both caches).
    queryFn:()=>requestPregame({data:{matchIds:[match.id]}}),
    enabled:canPreviewElo,
    staleTime:60_000,
    refetchInterval:3*60_000,
    refetchIntervalInBackground:false,
    refetchOnWindowFocus:true,
    retry:0,
  });
  const requestNews=useServerFn(getMatchNews);
  // v2 (2026-11-10): Liquipedia media entries of the two teams (was a paid web search).
  // The source changes when a tournament page is re-read (45 min at best): 15-min refetch.
  const matchNews=useQuery({
    queryKey:["match_news_v2",match.id],
    queryFn:()=>requestNews({data:{matchId:match.id}}),
    enabled:canPreviewElo,
    staleTime:5*60_000,
    refetchInterval:15*60_000,
    refetchIntervalInBackground:false,
    retry:0,
  });
  const isFavorite = favorites.settings.favoriteMatchIds.includes(match.id);
  const teamIds = useMemo(() => [match.team1_id, match.team2_id].filter((id): id is string => !!id),
    [match.team1_id, match.team2_id]);
  const maps = useQuery(matchMapsQuery(match.id));
  const stats = useQuery(teamStatisticsQuery(teamIds));
  const recent = useQuery(recentFinishedMatchesQuery);
  const fetchContext = useServerFn(getPandascoreMatchContext);
  // The live source lookup is admin-only on the server: members never request it
  // (they used to see "Consulta de fontes restrita ao administrador" as an error).
  const isAdmin = useQuery(currentUserQuery).data?.isAdmin === true;
  const pandaContext = useQuery({
    queryKey: ["pandascore_match_context", match.id],
    queryFn: () => fetchContext({ data: { matchId: match.id } }),
    enabled: match.source_id === "pandascore" && isAdmin,
    staleTime: 15 * 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  // Fixed per page view: an undated closed match has no pre-game cutoff.
  const [viewedAt] = useState(() => new Date().toISOString());
  const historyCutoff = historyAnchor(match.status, match.scheduled_at, viewedAt);
  const finished = useMemo(() => {
    const collected = new Map<string, HistoricGame>();
    for (const row of recent.data ?? []) {
      collected.set(row.source_url ?? row.id, row);
    }
    const context = pandaContext.data;
    if (context) {
      const localId = (externalId: string | undefined): string | null => {
        if (!externalId) return null;
        if (externalId === context.teamExternalIds.left) return match.team1_id;
        if (externalId === context.teamExternalIds.right) return match.team2_id;
        return "pandascore-team-" + externalId;
      };
      for (const entry of context.history) {
        collected.set(entry.sourceUrl ?? entry.externalId, {
          id: "pandascore-" + entry.externalId,
          source_url: entry.sourceUrl,
          scheduled_at: entry.scheduledAt,
          team1_id: localId(entry.team1?.externalId),
          team2_id: localId(entry.team2?.externalId),
          team1_score: entry.team1Score,
          team2_score: entry.team2Score,
          team1: entry.team1 ? { name: entry.team1.name } : null,
          team2: entry.team2 ? { name: entry.team2.name } : null,
          format: entry.format ?? null,
          tournament: entry.tournament ? { name: entry.tournament.name } : null,
        });
      }
    }
    return [...collected.values()]
      .filter((game) => historyCutoff !== null && !!game.scheduled_at && game.scheduled_at < historyCutoff)
      .sort((a, b) => (b.scheduled_at ?? "").localeCompare(a.scheduled_at ?? ""));
  }, [recent.data, pandaContext.data, historyCutoff, match.team1_id, match.team2_id]);
  // The same evidence pipeline powers the dashboard and individual fixtures.
  // It scans 2026 history for THESE teams rather than the last 350 global games.
  const dossier=confirmedPregame.data?.insights[match.id];
  const news=matchNews.data;
  // News is display-only context added to the dossier when it arrives; it never
  // changes the pick, a number or a gate. While the request is pending or after it
  // failed the block says so (loading / error), never a silent gap.
  const teamNews=useMemo(()=>newsForDossier({data:news,isError:matchNews.isError,isPending:matchNews.isPending},
    match.scheduled_at?Date.parse(match.scheduled_at):NaN,new Date().toISOString()),
    [news,matchNews.isError,matchNews.isPending,match.scheduled_at]);
  // Open fixture: the ledger row of THIS fixture (one indexed read). Its pick shows at once and is
  // grafted into the dossier, so a dossier computed or cached before the recording never erases it
  // (audit Z2, `withLedgerPick`); the dossier renders the same frozen pick.
  const ledgerQuery=useRecordedOpenLedger(match,canPreviewElo);
  const pregame=useMemo(()=>{
    const withNews=dossier&&teamNews?{...dossier,teamNews,newsAlerts:news?.newsAlerts??[]}:dossier;
    return withNews?withLedgerPick(withNews,ledgerQuery.data):withNews;
  },[dossier,teamNews,news,ledgerQuery.data]);
  // The ONE value reading of the pick (same as the Painel card and highlight): EV gross/net with the
  // minimum odd or the paper ledger's guard, plus liquidity and line move. Before kickoff only, like the card.
  const lineOpenings=useLineOpenings(quote?[match.id]:[]);
  const kickoffMs=match.scheduled_at?Date.parse(match.scheduled_at):NaN;
  const valueNow=Date.now();
  const valueView=pregamePickEligible(match,valueNow)&&displayMatchStatus(match,valueNow)!=="live"&&!(Number.isFinite(kickoffMs)&&kickoffMs<=valueNow)
    ?pickValueView(pregame,quote,match.id,valueNow,orientLineOpen(lineOpenings[match.id],match.team1_id,match.team2_id)):null;
  // Same call as MatchSummary's box (live keeps the pick recorded before kickoff).
  const mobilePick=botPickVisual({insight:pregame,team1:match.team1?.name??"Equipe 1",team2:match.team2?.name??"Equipe 2",
    live:match.status==="live",eligible:Boolean(pregame)});
  // Finished/cancelled: no dossier (canPreviewElo is false), so the box shows the pick
  // recorded in the ledger, never a fallback "Skippar" (bug hunt 2026-11-09).
  const closedQuery=useClosedMatchPick(match,match.team1?.name??"Equipe 1",match.team2?.name??"Equipe 2");
  const closedPick:ClosedPickBox|null=isClosedFixture(match.status)
    ?{pick:closedQuery.data??null,pending:closedQuery.isLoading,failed:closedQuery.isError}:null;
  // Until the dossier arrives, the pick already in the ledger shows at once (performance v1, 2026-11-10).
  const earlyFrozen=ledgerQuery.data?.frozen??null;
  const earlyPick=pregame||!earlyFrozen?null:ledgerPickVisual(earlyFrozen,match.team1?.name??"Equipe 1",match.team2?.name??"Equipe 2");
  // Audit Z3: without a pick the box says why (same publication state as the Painel card).
  const openLabel=pendingFallback(pickPendingText({hasPick:Boolean(earlyPick??mobilePick),eligible:canPreviewElo,
    teamsKnown:Boolean(match.team1_id&&match.team2_id),hasInsight:Boolean(pregame),insightLoading:confirmedPregame.isLoading,
    kickoffMs,now:valueNow,ledger:pregame?.ledgerState??ledgerQuery.data?.state??null,priceReadFailed:quote?.readFailed===true}));

  // One H2H rule for summary, tab and evidence: decisive finished series,
  // 24h embargo before kickoff, one entry per real fixture (feeds deduped).
  const h2h = useMemo(() => {
    const ids = new Set(headToHeadSeries(finished, match.team1_id, match.team2_id, match.scheduled_at).items.map((i) => i.id));
    return finished.filter((m) => ids.has(m.id)).slice(0, 8);
  }, [finished, match.team1_id, match.team2_id, match.scheduled_at]);
  const overallStats = (teamId: string | null) => (stats.data ?? []).find(
    (s) => s.team_id === teamId && !s.map_id && s.matches_played != null && s.matches_played > 0,
  );
  const first = overallStats(match.team1_id);
  const second = overallStats(match.team2_id);
  const winRate = (s: typeof first) => s && s.wins != null && s.matches_played
    ? s.wins / s.matches_played : null;
  const rate1 = winRate(first), rate2 = winRate(second);
  const mapStatRows = (stats.data ?? []).filter((s) =>
    !!s.map_id && s.maps_played != null && s.maps_played > 0 && s.wins != null
  );
  const mapIds = [...new Set(mapStatRows.map((s) => s.map_id))].slice(0, 7);
  const mapProjection=projectSeriesFromConfirmedMaps({
    format:match.format,team1Id:match.team1_id,team2Id:match.team2_id,
    confirmedMaps:(maps.data??[]).map(m=>({
      mapId:m.map_id,order:m.order_index,confirmed:m.confirmed,
    })),
    history:mapStatRows.map(s=>({
      teamId:s.team_id,mapId:s.map_id,mapsPlayed:s.maps_played,wins:s.wins,
    })),
  });
  const seriesScore = matchSeriesScore(match);
  const awaitingLive = match.status === "upcoming" && !!match.scheduled_at && new Date(match.scheduled_at).getTime() <= Date.now();
  const effectiveStatus = displayMatchStatus(match);
  const postponed = effectiveStatus === "postponed";
  const revisedTime = postponed && match.scheduled_at ? formatDateTime(match.scheduled_at, tz) : null;
  const status = effectiveStatus==="unconfirmed" ? "STATUS A CONFIRMAR" : awaitingLive ? "INÍCIO A CONFIRMAR" : statusLabel[effectiveStatus] || effectiveStatus;
  const heading=matchHeading({tournamentName:match.tournament?.name,stage:match.stage,liveEventName:citoEvent?.matchId===match.id?citoEvent.name:null});

  // Clean view by default; the full analysis mounts on demand (owner, 2026-11-16).
  const [fullView, setFullView] = useState(false);
  return (
    <div className="space-y-2">
      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(420px,0.75fr)]">
        <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        {/* Clean view (owner, 2026-11-16): following each team is in the full analysis. */}
        {fullView && [match.team1, match.team2].map((team) =>
          team ? <Button key={team.id} type="button" size="sm"
            className="h-11 px-3 text-xs sm:h-7 sm:px-2 sm:text-[11px]"
            variant={favorites.settings.favoriteTeamIds.includes(team.id) ? "secondary" : "outline"}
            disabled={favorites.isPending} onClick={() => favorites.toggleTeam(team.id)}
            title={"Seguir " + team.name}>
            {favorites.settings.favoriteTeamIds.includes(team.id) ? "★ " : "☆ "}
            {team.short_name ?? team.name}
          </Button> : null
        )}
        <Button type="button" variant={isFavorite ? "secondary" : "outline"} size="sm"
          className="h-11 px-3 text-xs sm:h-7 sm:px-2 sm:text-[11px]"
          disabled={favorites.isPending} onClick={() => favorites.toggleMatch(match.id)}>
          {isFavorite ? "★ Nos favoritos" : "☆ Favoritar partida"}
        </Button>
      </div>
      <Card className="overflow-hidden border-primary/15">
        <div className="flex items-start justify-between gap-3 border-b bg-muted/20 px-3 py-3 sm:px-4">
          <div className="flex min-w-0 items-start gap-2.5">
            <Trophy className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <h2 className="max-w-full min-w-0 text-sm font-bold leading-5 text-foreground sm:text-base"
                    title={heading.title}>
                  {heading.title}
                </h2>
                {heading.stage && <span className="whitespace-nowrap text-[10px] font-medium text-muted-foreground">
                  {heading.stage}
                </span>}
              </div>
              {match.format && <div className="mt-1"><Badge variant="muted">{match.format}</Badge></div>}
            </div>
          </div>
          <Badge variant={effectiveStatus === "live" ? "danger" : effectiveStatus === "unconfirmed" || awaitingLive || postponed ? "warning" : effectiveStatus === "finished" ? "success" : "muted"}>
            {effectiveStatus === "live" && <Radio className="mr-1 size-3 animate-pulse" />}
            {status}
          </Badge>
        </div>
        {postponed && (
          <div role="status" className="border-b border-warning/30 bg-warning/5 px-4 py-3 text-xs font-semibold text-warning">
            {revisedTime ? "Partida adiada · Novo horário: " + revisedTime
              : "Partida adiada · Horário ainda não disponível"}
          </div>
        )}
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 px-3 py-3 sm:gap-4 sm:px-4 sm:py-4">
          <div className="flex min-w-0 flex-col items-center justify-center gap-1.5 text-center">
            <TeamMark team={match.team1} size="small" />
            <h1 className="flex min-h-10 w-full min-w-0 items-center justify-center break-words px-1 text-center text-sm font-semibold leading-5 text-team-a [overflow-wrap:anywhere] sm:text-base"
                title={match.team1?.name ?? "A definir"}>
              {match.team1?.name ?? "A definir"}
            </h1>
          </div>
          <div className="flex min-w-[70px] flex-col items-center justify-center gap-0.5 text-center sm:min-w-[82px]">
            <span className="whitespace-nowrap text-xl font-bold tabular-nums leading-7 sm:text-2xl">{seriesScore}</span>
            <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Série</span>
          </div>
          <div className="flex min-w-0 flex-col items-center justify-center gap-1.5 text-center">
            <TeamMark team={match.team2} size="small" />
            <h1 className="flex min-h-10 w-full min-w-0 items-center justify-center break-words px-1 text-center text-sm font-semibold leading-5 text-team-b [overflow-wrap:anywhere] sm:text-base"
                title={match.team2?.name ?? "A definir"}>
              {match.team2?.name ?? "A definir"}
            </h1>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t bg-muted/10 px-3 py-2 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1"><CalendarClock className="size-3.5" />
            {postponed ? (revisedTime ? "Novo horário: " + revisedTime
              : "Horário ainda não disponível") : formatDateTime(match.scheduled_at, tz)}</span>
          {fullView && <span className="inline-flex items-center gap-1"><Clock3 className="size-3.5" />
            Atualizado: {formatDateTime(match.fetched_at, tz)}</span>}
        </div>
      </Card>

      {/* Phones (< md): the pick box sits above the odds card so the decision is in the
          first screen (designer review 2026-11-09: it was at y=969 on a 844-px screen).
          Same component and inputs as the summary box, which is shown from md up. */}
      <BotPickBox className="md:hidden" botVisual={closedPick?closedPick.pick?.visual??null:earlyPick??mobilePick}
        pending={closedPick?closedPick.pending:canPreviewElo && confirmedPregame.isLoading && !earlyPick}
        failed={closedPick?closedPick.failed:canPreviewElo && confirmedPregame.isError} team1Name={match.team1?.name ?? "Equipe 1"}
        cell={marketCell(quote, match.id, Date.now())} value={valueView} closed={closedPick?.pick} openLabel={openLabel}/>

      {(match.status==="live"||match.status==="upcoming")&&(oddsUsable?oddsView:
        // Space for the Polymarket card while its query loads (CLS review
        // 2026-11-09: it arrived ~1-5 s late and pushed the tabs down 252 px;
        // ~93% of open fixtures have a book). Collapses if no usable quote.
        liveOdds.isPending?<div aria-hidden="true" data-odds-placeholder=""
          className="min-h-[292px] animate-pulse rounded-lg border border-border/40 bg-muted/10 sm:min-h-[241px]"/>:null)}

      {/* Live sports state of the linked Polymarket event (R52): display only, keyed by fixture so a
          different match starts from nothing; never the odds card and never a pick input. */}
      {(effectiveStatus==="live"||awaitingLive)&&<MatchLiveStatus key={match.id} quote={quote}
        team1={match.team1?.name??"Equipe 1"} team2={match.team2?.name??"Equipe 2"} tz={tz}/>}

      {pandaContext.isPending && isAdmin && match.source_id === "pandascore" && (
        <p className="text-xs text-muted-foreground">Consultando confrontos anteriores e jogadores na PandaScore…</p>
      )}
      {pandaContext.isError && (
        <p role="status" className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-xs text-warning">
          Não foi possível carregar os dados complementares: {friendlyErrorMessage(pandaContext.error)}
        </p>
      )}

          {/* Clean view by default (owner, 2026-11-16: "quando clicar pra ver a partida, não ter aquele 1 milhão
              de informações"): pick, odd and the short summary only; the full analysis (tabs, models, market,
              maps, players, history) mounts only when asked, so it costs nothing until then. */}
          {!fullView ? (
            <div className="space-y-2" data-clean-view="">
              <SectionCard title="Resumo da partida" icon={<Swords className="size-3.5" />}>
                <MatchSummary tz={tz} status={status} live={match.status==="live"} isLan={match.is_lan??(pregame?.venue?.type==="offline"?true:pregame?.venue?.type==="online"?false:null)} format={match.format}
                  tournament={match.tournament?.name ?? null} kickoff={match.scheduled_at}
                  team1={{ id: match.team1_id, name: match.team1?.name ?? "Equipe 1" }}
                  team2={{ id: match.team2_id, name: match.team2?.name ?? "Equipe 2" }}
                  games={finished} h2h={h2h} insight={pregame} pending={canPreviewElo && confirmedPregame.isLoading} failed={canPreviewElo && confirmedPregame.isError}
                  marketCellView={marketCell(quote, match.id, Date.now())} valueView={valueView} closedPick={closedPick} earlyPick={earlyPick} openLabel={openLabel} full={false} />
              </SectionCard>
              <Button type="button" variant="outline" className="w-full gap-1.5" data-full-analysis-toggle=""
                onClick={() => setFullView(true)}>
                Ver análise completa <ChevronDown className="size-4" aria-hidden="true" />
              </Button>
            </div>
          ) : (<div className="min-w-0 space-y-2" data-full-view="">
            <Button type="button" variant="ghost" size="sm" className="gap-1.5 text-xs text-muted-foreground" data-full-analysis-toggle=""
              onClick={() => setFullView(false)}>
              <ChevronUp className="size-4" aria-hidden="true" /> Mostrar só o essencial
            </Button>
          <Tabs defaultValue="overview" className="min-w-0">
            <TabsList className="flex h-auto w-full justify-start gap-0.5 overflow-x-auto rounded-md border bg-card p-1 [&_button]:min-h-11 [&_button]:px-2.5 [&_button]:text-xs sm:[&_button]:min-h-0">
              <TabsTrigger value="overview">Resumo</TabsTrigger>
              <TabsTrigger value="maps">Mapas</TabsTrigger>
              <TabsTrigger value="players">Jogadores</TabsTrigger>
              <TabsTrigger value="h2h">Confrontos</TabsTrigger>
              <TabsTrigger value="model">Modelo</TabsTrigger>
            </TabsList>
            <TabsContent value="overview" className="space-y-2 pt-2">
              <SectionCard title="Resumo da partida" icon={<Swords className="size-3.5" />}>
                <MatchSummary tz={tz} status={status} live={match.status==="live"} isLan={match.is_lan??(pregame?.venue?.type==="offline"?true:pregame?.venue?.type==="online"?false:null)} format={match.format}
                  tournament={match.tournament?.name ?? null} kickoff={match.scheduled_at}
                  team1={{ id: match.team1_id, name: match.team1?.name ?? "Equipe 1" }}
                  team2={{ id: match.team2_id, name: match.team2?.name ?? "Equipe 2" }}
                  games={finished} h2h={h2h} insight={pregame} pending={canPreviewElo && confirmedPregame.isLoading} failed={canPreviewElo && confirmedPregame.isError}
                  marketCellView={marketCell(quote, match.id, Date.now())} valueView={valueView} closedPick={closedPick} earlyPick={earlyPick} openLabel={openLabel} />
              </SectionCard>
              {canPreviewElo&&pregame&&<PregameInsightPanel insight={pregame} tz={tz}
                kickoffMs={kickoffMs} priceReadFailed={quote?.readFailed===true}
                team1Name={match.team1?.name??"Equipe 1"}
                team2Name={match.team2?.name??"Equipe 2"} />}
              {canPreviewElo&&pregame&&<MarketAnalysisPanel
                matchId={match.id}
                status={match.status==="live"?"live":"upcoming"}
                quote={quote} assessment={pregame.assessment}
                team1={match.team1?.name??"Equipe 1"}
                team2={match.team2?.name??"Equipe 2"}
                score={{team1:match.team1_score,team2:match.team2_score}}/>}
              <WhyPickPanel matchId={match.id} insight={pregame} tz={tz} team1={match.team1?.name??"Equipe 1"} team2={match.team2?.name??"Equipe 2"}
                pickName={pregame?unifiedPickVisual(botPickVisual({insight:pregame,team1:match.team1?.name??"Equipe 1",team2:match.team2?.name??"Equipe 2",
                  live:match.status==="live",eligible:true}),mlPickView(pregame.mlForecast,match.team1?.name??"Equipe 1",match.team2?.name??"Equipe 2",fallbackPickSampleOk(pregame.form1,pregame.form2)),
                  ensemblePickView(pregame.ensembleP1,match.team1?.name??"Equipe 1",match.team2?.name??"Equipe 2",pregame.agreementGate?.removed===true,fallbackPickSampleOk(pregame.form1,pregame.form2)))?.name??null:null}/>
              <MapOutlookPanel matchId={match.id} team1={match.team1?.name??"Equipe 1"} team2={match.team2?.name??"Equipe 2"}
                live={match.status==="live"} score1={match.team1_score} score2={match.team2_score}/>
              {canPreviewElo&&confirmedPregame.isLoading&&
                <Card className="p-4 text-xs text-muted-foreground">
                  Consultando resultados anteriores de 2026 e jogos recém-finalizados…
                </Card>}
              {canPreviewElo&&confirmedPregame.isError&&
                <Card className="p-4 text-xs text-warning">
                  Análise histórica temporariamente indisponível. Os dados da partida continuam acessíveis.
                </Card>}
            </TabsContent>

            <TabsContent value="maps" className="space-y-4 pt-3">
              <SectionCard title="Mapas desta série" icon={<MapIcon className="size-4" />}>
                {maps.data?.length ? (
                  <div className="space-y-2">
                    {maps.data.map((item) => (
                      <div key={item.id} className="flex items-center justify-between rounded-lg border bg-muted/10 p-3">
                        <div>
                          <p className="text-sm font-semibold">Mapa {item.order_index}: {item.map?.display_name ?? "A definir"}</p>
                          <p className="text-xs text-muted-foreground">
                            {item.veto_action ? "Veto: " + item.veto_action : item.confirmed ? "Confirmado" : "Pendente"}
                          </p>
                        </div>
                        <span className="text-sm font-semibold tabular-nums">
                          {item.team1_score != null && item.team2_score != null
                            ? String(item.team1_score) + " : " + String(item.team2_score) : "—"}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : <Placeholder title="Mapas e vetos ainda não informados"
                  detail="A API gratuita da PandaScore fornece partidas e resultados, mas os mapas individuais e os vetos da série exigem uma fonte ou licença específica. Ainda não temos esses registros." />}
              </SectionCard>
              <SectionCard title="Map pool das equipes" icon={<MapIcon className="size-4" />}>
                <MapPool mapIds={mapIds} rows={mapStatRows} team1Id={match.team1_id} team2Id={match.team2_id} />
              </SectionCard>
              <SectionCard title="Cenários da série por mapas" icon={<Activity className="size-4" />}>
                {mapProjection ? <div className="space-y-3">
                  <p className="text-xs text-muted-foreground">
                    Projeção exploratória dos vetos confirmados com no mínimo oito mapas de histórico por equipe.
                    Esta estimativa é separada do Elo e ainda não foi calibrada externamente.
                  </p>
                  <div className="space-y-1">
                    {mapProjection.maps.map(map=><div key={map.mapId}
                      className="flex justify-between gap-2 rounded-md bg-muted/15 px-3 py-2 text-xs">
                      <span className="truncate">Mapa {map.order}: {map.mapId}</span>
                      <span className="shrink-0 font-semibold tabular-nums">
                        {formatPct(map.probabilityTeam1,1)} · {formatPct(1-map.probabilityTeam1,1)}
                      </span>
                    </div>)}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {mapProjection.series.outcomes.map(outcome=><div key={outcome.score}
                      className="flex justify-between gap-2 rounded-md border p-2 text-xs">
                      <strong>{outcome.score}</strong>
                      <span className="tabular-nums">{formatPct(outcome.probability,1)}</span>
                    </div>)}
                  </div>
                </div> : <Placeholder title="Projeção por mapas ainda indisponível"
                  detail="Precisamos de vetos/mapas confirmados e de ao menos oito mapas históricos por equipe em cada mapa da série. Não projetamos mapas aleatórios."/>}
              </SectionCard>
            </TabsContent>

            <TabsContent value="players" className="pt-2">
              <SectionCard title="Jogadores desta partida" icon={<Users className="size-4" />}>
                <div className="grid grid-cols-2 gap-2 sm:gap-3">
                  {[match.team1,match.team2].map((team,i)=>{
                    const players=orderedLiveLineups?.[i]?.players??[];
                    return <div key={team?.id??i} className="min-w-0">
                      <p className="mb-2 truncate border-b pb-2 text-xs font-semibold">{team?.name??"Equipe"}</p>
                      {players.length===5
                        ? <div className="space-y-1">
                            {players.map((player)=>(
                              <div key={player.id??player.nickname}
                                className="flex min-w-0 items-center gap-2 rounded-md bg-muted/20 px-2 py-1.5 text-xs font-medium">
                                <PlayerPortrait name={player.nickname} url={player.imageUrl}/>
                                <span className="min-w-0 truncate">{player.nickname}</span>
                              </div>
                            ))}
                          </div>
                        : <p className="rounded-md border border-dashed px-3 py-5 text-center text-xs text-muted-foreground">
                            {showCito
                              ? "Aguardando 5 jogadores identificados no placar ao vivo."
                              : "Titulares desta partida não confirmados."}
                          </p>}
                    </div>;
                  })}
                </div>
                {orderedLiveLineups&&<p className="mt-2 text-[10px] text-muted-foreground">
                  Cinco participantes por equipe, conforme o scoreboard desta partida na CitoAPI.
                  Atualizado: {formatDateTime(liveLineups?.lineups.observedAt??null,tz)}.
                </p>}
              </SectionCard>
            </TabsContent>

            <TabsContent value="h2h" className="space-y-4 pt-3">
              <SectionCard title="Histórico de confrontos diretos" icon={<Swords className="size-4" />}>
                <HeadToHead matches={h2h} tz={tz} />
              </SectionCard>
              <SectionCard title="Últimos resultados registrados" icon={<Clock3 className="size-4" />}>
                <TeamHistory label={match.team1?.name ?? "Equipe 1"} teamId={match.team1_id} games={finished} before={match.scheduled_at} tz={tz} />
                <div className="border-t" />
                <TeamHistory label={match.team2?.name ?? "Equipe 2"} teamId={match.team2_id} games={finished} before={match.scheduled_at} tz={tz} />
              </SectionCard>
            </TabsContent>

            <TabsContent value="model" className="space-y-4 pt-3">
              <SectionCard title="Projeção quantitativa pré-jogo" icon={<Activity className="size-4" />}>
                {savedPreMatch && savedOnSlots ? <div className="space-y-3">
                  <p className="text-xs font-semibold text-primary">Previsão pré-jogo registrada</p>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-md bg-muted/20 p-3">
                      <p className="truncate text-xs text-muted-foreground">{match.team1?.name}</p>
                      <p className="text-xl font-bold tabular-nums">{formatPct(savedOnSlots.team1,1)}</p>
                    </div>
                    <div className="rounded-md bg-muted/20 p-3">
                      <p className="truncate text-xs text-muted-foreground">{match.team2?.name}</p>
                      <p className="text-xl font-bold tabular-nums">{formatPct(savedOnSlots.team2,1)}</p>
                    </div>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Versão: {savedPreMatch.model_version_id} · Registrada em {formatDateTime(savedPreMatch.created_at,tz)}.
                    Valores imutáveis, independentes de odds.
                    {savedPreMatch.resolved_at?" Resultado avaliado.":" Aguardando resultado oficial."}
                  </p>
                </div> : canPreviewElo && eloPrediction?.sufficientData ? (
                  <div className="space-y-4">
                    <p className="text-xs leading-5 text-muted-foreground">
                      Estimativa exploratória a partir de séries encerradas reais. Não usa odds, mas ainda não considera vetos nem alterações de escalação.
                    </p>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-lg bg-muted/20 p-4">
                        <p className="truncate text-xs text-muted-foreground">{match.team1?.name}</p>
                        <p className="mt-1 text-2xl font-bold tabular-nums text-team-a">{formatPct(eloPrediction.probability1)}</p>
                        <p className="text-xs text-muted-foreground">Elo {Math.round(eloPrediction.team1.rating)} · {eloPrediction.team1.games} jogos</p>
                      </div>
                      <div className="rounded-lg bg-muted/20 p-4">
                        <p className="truncate text-xs text-muted-foreground">{match.team2?.name}</p>
                        <p className="mt-1 text-2xl font-bold tabular-nums text-team-b">{formatPct(eloPrediction.probability2)}</p>
                        <p className="text-xs text-muted-foreground">Elo {Math.round(eloPrediction.team2.rating)} · {eloPrediction.team2.games} jogos</p>
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Histórico total: {eloPrediction.historicalSamples} séries.
                      Avaliações cronológicas disponíveis: {elo.data?.evaluationCount ?? 0}.
                      Não é uma previsão registrada ou um sinal de aposta.
                    </p>
                  </div>
                ) : canPreviewElo && coldStart ? (
                  <ColdStartBox result={coldStart} team1={match.team1?.name ?? "Equipe 1"} team2={match.team2?.name ?? "Equipe 2"}
                    games1={eloTeam1?.games ?? 0} games2={eloTeam2?.games ?? 0} samples={elo.data?.finishedCount ?? 0} />
                ) : <Placeholder title={canPreviewElo ? "Ainda não há base para estimar a partida" : "Projeção disponível só antes do início"}
                  detail={canPreviewElo ? "Nenhuma das equipes tem séries encerradas suficientes no histórico importado." :
                    "Partidas encerradas, adiadas sem confirmação ou canceladas não recebem nova projeção."} />}
              </SectionCard>
            </TabsContent>
          </Tabs>
          </div>)}
          {/* Without a usable odd the book card goes below the summary so the pick stays above the fold (designer review 2026-11-09). */}
          {(match.status==="live"||match.status==="upcoming")&&!oddsUsable&&oddsView}
        </div>

        <aside className="min-w-0 space-y-2.5">
          <StreamPanel key={match.id} matchId={match.id} officialUrl={citoStream} />
          {showCito && <CitoTestPanel compact
            suggestedTeams={[match.team1?.name??"Equipe 1",match.team2?.name??"Equipe 2"]}
            onOfficialStream={setCitoStream} onConfirmedLineups={saveLiveLineups} onEventName={setLiveEvent}/>}
          {fullView && <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b bg-muted/10 px-3 py-2">
              <span className="flex items-center gap-1.5 text-xs font-semibold"><Activity className="size-3.5 text-primary"/>Histórico e equipes</span>
              <span className="text-[10px] text-muted-foreground">Dados verificados</span>
            </div>
            {historyCutoff===null&&<p className="border-b px-3 py-2 text-[11px] text-muted-foreground">
              Sem data oficial desta partida: o histórico anterior a ela não pode ser determinado.</p>}
            <Tabs defaultValue="form">
              <TabsList className="flex h-auto w-full justify-start rounded-none bg-transparent p-1 [&_button]:min-h-11 [&_button]:px-2.5 [&_button]:text-[11px] sm:[&_button]:min-h-0">
                <TabsTrigger value="form">Forma</TabsTrigger>
                <TabsTrigger value="map">Map pool</TabsTrigger>
                <TabsTrigger value="h2h">H2H</TabsTrigger>
                <TabsTrigger value="teams">Equipes</TabsTrigger>
              </TabsList>
              <div className="border-t px-3 pb-2">
                <TabsContent value="form" className="mt-1">
                  <TeamHistory label={match.team1?.name??"Equipe 1"} teamId={match.team1_id} games={finished} before={match.scheduled_at} tz={tz}/>
                  <div className="border-t"/>
                  <TeamHistory label={match.team2?.name??"Equipe 2"} teamId={match.team2_id} games={finished} before={match.scheduled_at} tz={tz}/>
                </TabsContent>
                <TabsContent value="map" className="mt-2">
                  <MapPool mapIds={mapIds} rows={mapStatRows} team1Id={match.team1_id} team2Id={match.team2_id} compact/>
                </TabsContent>
                <TabsContent value="h2h" className="mt-2"><HeadToHead matches={h2h.slice(0,3)} tz={tz}/></TabsContent>
                <TabsContent value="teams" className="mt-2">
                  <div className="grid grid-cols-2 gap-2 text-center text-xs">
                    <div className="rounded-md bg-muted/20 p-2"><p className="truncate text-muted-foreground">{match.team1?.name}</p>
                      <strong>{rate1!==null?formatPct(rate1,0):"—"}</strong></div>
                    <div className="rounded-md bg-muted/20 p-2"><p className="truncate text-muted-foreground">{match.team2?.name}</p>
                      <strong>{rate2!==null?formatPct(rate2,0):"—"}</strong></div>
                  </div>
                  <p className="mt-1 text-[10px] text-muted-foreground">Vitórias históricas registradas, não probabilidades.</p>
                </TabsContent>
              </div>
            </Tabs>
          </Card>}
        </aside>
      </div>
    </div>
  );
}

function MapPool({ mapIds, rows, team1Id, team2Id, compact = false }: {
  mapIds: (string | null)[];
  rows: { team_id: string; map_id: string | null; maps_played: number | null; wins: number | null; map?: { display_name: string } | null }[];
  team1Id: string | null;
  team2Id: string | null;
  compact?: boolean;
}) {
  if (!mapIds.length) return <p className="text-xs text-muted-foreground">Estatísticas por mapa ainda não fornecidas pela fonte.</p>;
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-3 border-b pb-2 text-[10px] uppercase tracking-wide text-muted-foreground">
        <span>Mapa</span><span>Equipe 1</span><span>Equipe 2</span>
      </div>
      {mapIds.slice(0, compact ? 5 : 7).map((mapId) => {
        const first = rows.find((r) => r.map_id === mapId && r.team_id === team1Id);
        const second = rows.find((r) => r.map_id === mapId && r.team_id === team2Id);
        const rate = (row: typeof first) =>
          row && row.wins != null && row.maps_played ? formatPct(row.wins / row.maps_played, 0) : "—";
        return (
          <div key={mapId || "unknown"} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 rounded-md bg-muted/15 px-3 py-2 text-xs">
            <span className="truncate font-medium">{first?.map?.display_name ?? second?.map?.display_name ?? mapId}</span>
            <span className="min-w-12 text-right font-semibold tabular-nums text-team-a">{rate(first)}</span>
            <span className="min-w-12 text-right font-semibold tabular-nums text-team-b">{rate(second)}</span>
          </div>
        );
      })}
      <p className="text-[11px] text-muted-foreground">Taxa de vitória histórica em cada mapa, quando cadastrada. Não é previsão.</p>
    </div>
  );
}

function HeadToHead({ matches, tz }: { matches: HistoricGame[]; tz: string }) {
  if (!matches.length) {
    return <Placeholder title="Sem confrontos diretos registrados"
      detail="Nenhum confronto confirmado apareceu nos resultados consultados. A PandaScore gratuita não fornece detalhes de mapas e vetos." />;
  }
  return (
    <div className="space-y-2">
      {matches.map((m) => (
        <div key={m.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 rounded-lg border p-3">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold">{m.team1?.name ?? "Equipe 1"} vs {m.team2?.name ?? "Equipe 2"}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">{formatDateTime(m.scheduled_at, tz)}</p>
          </div>
          <span className="self-center text-sm font-bold tabular-nums">
            {m.team1_score != null && m.team2_score != null
              ? String(m.team1_score) + " : " + String(m.team2_score) : "—"}
          </span>
        </div>
      ))}
    </div>
  );
}

function SummaryCell({ label, value }: { label: string; value: ReactNode }) {
  return <div className="min-w-0 rounded-md bg-muted/20 px-2.5 py-2">
    <p className="text-[10px] text-muted-foreground">{label}</p>
    <p className="truncate text-xs font-semibold">{value}</p>
  </div>;
}

/** Concise, verifiable pre-game summary. Missing items say "não disponível"
 * individually; history is strictly before kickoff. */
/** The "7x Bot" box: the one pick, its % and the picked side's odd. Same content
 * wherever it is placed (designer review 2026-11-09: on phones it moves above the
 * odds card so the pick is inside the first screen). */
type ClosedPickBox = { pick: ClosedMatchPick | null; pending: boolean; failed: boolean };
function BotPickBox({ botVisual, pending, failed, team1Name, cell, value, className = "", closed, openLabel }: {
  botVisual: ReturnType<typeof botPickVisual>; pending: boolean; failed: boolean; team1Name: string;
  cell?: ReturnType<typeof marketCell> | undefined; value?: ReturnType<typeof pickValueView> | undefined; className?: string;
  /** Closed fixture: the ledger reading (label instead of "Skippar", result instead of the odd). */
  closed?: ClosedMatchPick | null | undefined;
  /** Open fixture without a pick: its publication state (audit Z3), instead of "Skippar". */
  openLabel?: string | undefined;
}) {
  // While the dossier loads, phones reserve the height of a pick without a value badge
  // (95 px at 393 px wide; Skippar is 60, a pick with odd and badge 141). 64% of the
  // fixtures of 2026-11-06..09 had a pick, so this is the smallest expected shift of the
  // content below (performance review round 2, CLS). md+ is unchanged.
  const reserve = pending && !botVisual ? "min-h-[95px] md:min-h-0 " : "";
  return <div data-bot-pick-box="" className={"rounded-md border px-3 py-2 " + reserve +
    (botVisual?"border-[#39FF88]/35 bg-[#39FF88]/[0.06] ":"border-border/60 bg-muted/10 ") + className}>
    <p className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">7x Bot</p>
    <div className="mt-1">
      {/* Same inline line box as the "Skippar" span (the old block <p> was 8 px shorter). */}
      {pending && !botVisual ? <span className="text-xs text-muted-foreground">Analisando…</span> :
        failed && !botVisual ? <span className="text-xs text-muted-foreground" role="status">Análise indisponível</span> :
        <BotPickSignal visual={botVisual} fallback={closed ? closed.label : openLabel}/>}
    </div>
    {botVisual && (closed ? closed.note && <p className="mt-1 text-[11px] text-muted-foreground">{closed.note}</p>
      : <PickOddLine visual={botVisual} team1={team1Name} cell={cell} value={value} />)}
  </div>;
}

function MatchSummary({ tz, status, live, isLan, format, tournament, kickoff, team1, team2, games, h2h, insight, pending, failed = false, marketCellView, valueView, closedPick = null, earlyPick = null, openLabel, full = true }: {
  tz: string; status: string; live:boolean; isLan: boolean | null; format: string | null; tournament: string | null;
  kickoff: string | null; team1: { id: string | null; name: string }; team2: { id: string | null; name: string };
  games: HistoricGame[]; h2h: HistoricGame[]; insight: PregameInsight | undefined; pending: boolean;
  /** The dossier request failed: show "Análise indisponível", never a false "Skippar". */
  failed?: boolean;
  /** Fresh tradeable Polymarket odds of both sides (display only; never chooses the pick). */
  marketCellView?: ReturnType<typeof marketCell> | undefined;
  valueView?: PickOddsView | null | undefined;
  /** Finished/cancelled fixture: the ledger pick replaces the dossier reading. */
  closedPick?: ClosedPickBox | null;
  /** Recorded pick of an open fixture, shown while the dossier loads. */
  earlyPick?: BotPickVisual | null;
  /** Publication state of an open fixture without a pick (audit Z3). */
  openLabel?: string | undefined;
  /** Clean view (owner, 2026-11-16: "só o necessário"): no evidence text and no per-fact source line;
   * the full analysis shows both. */
  full?: boolean;
}) {
  const botVisual=botPickVisual({
    insight,team1:team1.name,team2:team2.name,live,
    // Live keeps the pick recorded before kickoff (botPickVisual never recomputes one).
    eligible:Boolean(insight),
  });
  // Policy p8: only the pick recorded in the ledger is presented as a pick.
  const pick = ledgerPickDisplay(pickDisplay(insight?.assessment),
    botVisual ? { side: botVisual.name === team1.name ? "team1" : "team2", kind: botVisual.kind } : null);
  const last1 = teamSeriesHistory(games, team1.id, kickoff, 5);
  const last2 = teamSeriesHistory(games, team2.id, kickoff, 5);
  // The engine's count (verified base, 24h embargo) is canonical whenever the
  // pre-game analysis exists, so the summary never disagrees with the bars.
  const local = headToHeadSeries(h2h, team1.id, team2.id, kickoff);
  // Every line carries its source and date (Analista Esportivo v1, dossier-facts.ts).
  const facts = matchSummaryFacts({ team1: team1.name, team2: team2.name, last1, last2, kickoff, tz,
    h2h: insight ? insight.h2h : local,
    rank: insight ? { team1: insight.rank1?.position ?? null, team2: insight.rank2?.position ?? null, date: insight.rankingDate } : null });
  return <div className="space-y-2.5">
    {/* md+: the pick box leads the summary; phones get the same box above the odds card. */}
    <BotPickBox className="hidden md:block" botVisual={closedPick?closedPick.pick?.visual??null:(!insight&&earlyPick)||botVisual} pending={closedPick?closedPick.pending:pending&&!earlyPick}
      failed={closedPick?closedPick.failed:failed} team1Name={team1.name} cell={marketCellView} value={valueView} closed={closedPick?.pick} openLabel={openLabel}/>
    {/* Evidence detail sits outside the pick box: one label per pick (designer review 2026-11-09). */}
    {full && pick.side && <EvidenceDetails pick={pick} leanOf={pick.tier === "lean" && botVisual ? { name: botVisual.name, percent: botVisual.percent } : null}/>}
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <SummaryCell label="Torneio" value={tournament ?? "não disponível"} />
      <SummaryCell label="Formato" value={format ?? "não disponível"} />
      <SummaryCell label="Horário" value={kickoff ? formatDateTime(kickoff, tz) : "a confirmar"} />
      <SummaryCell label="Status" value={status + (isLan === null ? "" : isLan ? " · LAN" : " · Online")} />
    </div>
    <ul className="space-y-1 text-[11px] leading-5 text-muted-foreground">
      {facts.map((x) => <li key={x.id} data-fact={"summary:" + x.id}>
        <strong className="text-foreground">{x.label}:</strong> {x.text}
        {full && <FactSource source={x.source} date={x.date} />}
      </li>)}
    </ul>
  </div>;
}

/** Odd of the shown pick; the value reading is the shared `ValueBadge` (board-view `pickValueView`),
 * identical to the Painel card and highlight, never an ad-hoc % × odd. */
function PickOddLine({ visual, team1, cell, value }: { visual: { name: string; percent: number | null }; team1: string;
  cell?: ReturnType<typeof marketCell> | undefined; value?: PickOddsView | null | undefined }) {
  if (!cell || cell.kind !== "odds") return <p className="mt-1 text-[11px] text-muted-foreground">Sem odd verificada da Polymarket agora.</p>;
  const odd = value?.odd ?? (visual.name === team1 ? cell.odds1 : cell.odds2);
  return (
    <div className="mt-1 text-[11px]">
      <span className="font-mono font-semibold">@{formatDecimalOdds(odd)}</span>
      {value && <ValueBadge v={value} />}
    </div>
  );
}

/** Data-based explanation of the evidence bars; level is not a probability. */
function EvidenceDetails({ pick, leanOf = null }: { pick: ReturnType<typeof pickDisplay>;
  /** p11 lean: the chosen team and its frozen model % (null when R15 hides it). */
  leanOf?: { name: string; percent: number | null } | null }) {
  // Consensus and moderate picks are also recorded model forecasts: never call them exploratory.
  const recorded = pick.tier === "model" || pick.tier === "consensus" || pick.tier === "moderate" || pick.tier === "lean";
  return <div className="space-y-1 px-1 text-[10px] leading-4 text-muted-foreground">
    <p>Cobertura de dados: <strong className="text-foreground">{EVIDENCE_TEXT[pick.level].toLowerCase()}</strong> · origem: {pick.tier === "lean" ? "inclinação registrada antes do jogo pela regra p11 (abaixo dos limiares de confiança)" : recorded ? "previsão do modelo registrada antes do jogo" : pick.tier === "preliminary" ? "estimativa preliminar (amostra mínima)" : "opinião exploratória de forma"}. As barras medem a evidência verificada antes do jogo, não a chance de vitória.</p>
    {leanOf && <p data-lean-note="">Baixa confiança aqui quer dizer jogo equilibrado para os modelos
      {leanOf.percent !== null ? <> ({leanOf.name} com {leanOf.percent.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%, abaixo de 58%)</> : null}, não falta de dados:
      as barras medem os dados verificados do lado escolhido.</p>}
    {pick.evidence?.reasons.map((r) => <p key={r}>{r}</p>)}
    {!recorded && <p>Não é probabilidade calibrada, previsão registrada nem sugestão de stake.</p>}
  </div>;
}

function ColdStartBox({ result, team1, team2, games1, games2, samples }: {
  result: ColdStartResult; team1: string; team2: string; games1: number; games2: number; samples: number;
}) {
  const lean = result.lean === "team1" ? team1 : result.lean === "team2" ? team2 : null;
  if (result.tier === "none") return <Placeholder title="Sem palpite fundamentado"
    detail={(games1 === 0 ? team1 : team2) + " não tem séries encerradas no histórico importado. Sem viés e sem percentual (0u)."} />;
  if (result.tier === "calibrated" && result.probability1 !== null) return <div className="space-y-3">
    <p className="text-xs leading-5 text-muted-foreground">
      Estimativa exploratória do Elo a partir de séries encerradas reais ({samples} no total). Não usa odds e não é previsão registrada.
    </p>
    <div className="grid grid-cols-2 gap-3">
      <div className="rounded-lg bg-muted/20 p-3"><p className="truncate text-xs text-muted-foreground">{team1}</p>
        <p className="mt-1 text-2xl font-bold tabular-nums text-team-a">{formatPct(result.probability1)}</p>
        <p className="text-xs text-muted-foreground">{games1} séries</p></div>
      <div className="rounded-lg bg-muted/20 p-3"><p className="truncate text-xs text-muted-foreground">{team2}</p>
        <p className="mt-1 text-2xl font-bold tabular-nums text-team-b">{formatPct(1 - result.probability1)}</p>
        <p className="text-xs text-muted-foreground">{games2} séries</p></div>
    </div>
  </div>;
  return <div className="space-y-2">
    <p className="text-xs font-semibold text-warning">Estimativa preliminar · não validada nem calibrada</p>
    <p className="text-sm font-bold">{lean ? "Viés: " + lean : "Sem vantagem identificável"}</p>
    <p className="text-[11px] leading-5 text-muted-foreground">
      Elo com amostra pequena ({team1}: {games1} séries · {team2}: {games2} séries · {samples} séries no total).
      O resultado é encolhido em direção a 50% com peso {Math.round(result.weight * 100)}% (m/(m+10), m = menor amostra),
      por isso não mostramos percentual. A projeção completa exige 50 séries no total e 5 por equipe.
      Não usa odds; só resultados com mais de 24h antes de agora.
    </p>
  </div>;
}
