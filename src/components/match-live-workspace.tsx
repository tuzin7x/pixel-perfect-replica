import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity, CalendarClock, CheckCircle2, CirclePlay, Clock3, ExternalLink, Info,
  Link2, LoaderCircle, Map as MapIcon, Radio, RefreshCw, ShieldCheck, Swords, Trophy, Users, Video,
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
  activeRostersQuery, matchMapsQuery, recentFinishedMatchesQuery,
  teamStatisticsQuery, type MatchRow,
} from "@/lib/queries";
import { formatDateTime, formatPct } from "@/lib/format";
import { useMatchFavorites } from "@/lib/use-favorites";
import { eloReportQuery } from "@/lib/queries";

type Match = MatchRow;
type Team = NonNullable<Match["team1"]>;
type HistoricGame = Pick<Match, "id" | "scheduled_at" | "team1_id" | "team2_id" | "team1_score" | "team2_score"> & {
  team1?: { name: string } | null;
  team2?: { name: string } | null;
  source_url?: string | null;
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

function SectionCard({ title, eyebrow, children, icon }: {
  title: string; eyebrow?: string; children: ReactNode; icon?: ReactNode;
}) {
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b bg-muted/15 px-4 py-3">
        <div className="flex items-center gap-2">
          {icon && <span className="text-primary">{icon}</span>}
          <div>
            {eyebrow && <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">{eyebrow}</p>}
            <h3 className="text-sm font-semibold">{title}</h3>
          </div>
        </div>
      </div>
      <div className="p-4">{children}</div>
    </Card>
  );
}

function Placeholder({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed bg-background/25 px-4 py-8 text-center">
      <Info className="size-5 text-muted-foreground" />
      <p className="text-sm font-semibold">{title}</p>
      <p className="max-w-xs text-xs leading-5 text-muted-foreground">{detail}</p>
    </div>
  );
}

function outcome(m: HistoricGame, teamId: string): "W" | "L" | null {
  if (m.team1_score == null || m.team2_score == null || m.team1_score === m.team2_score) return null;
  if (m.team1_id === teamId) return m.team1_score > m.team2_score ? "W" : "L";
  if (m.team2_id === teamId) return m.team2_score > m.team1_score ? "W" : "L";
  return null;
}

function FormStrip({ label, teamId, games }: { label: string; teamId: string | null; games: HistoricGame[] }) {
  const form = teamId ? games.filter((m) =>
    m.team1_id === teamId || m.team2_id === teamId,
  ).map((m) => outcome(m, teamId)).filter((r): r is "W" | "L" => r !== null).slice(0, 5) : [];
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <span className="min-w-0 truncate text-xs font-medium">{label}</span>
      {form.length ? (
        <div className="flex shrink-0 gap-1" aria-label={"Últimos resultados de " + label}>
          {form.map((r, i) => (
            <span key={i} className={
              "flex size-6 items-center justify-center rounded-full text-[10px] font-bold " +
              (r === "W" ? "bg-emerald-500/20 text-emerald-400" : "bg-red-500/20 text-red-400")
            }>{r}</span>
          ))}
        </div>
      ) : <span className="text-xs text-muted-foreground">Sem histórico disponível</span>}
    </div>
  );
}

function StreamPanel({ matchId }: { matchId: string }) {
  const [draftUrl, setDraftUrl] = useState("");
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
    <SectionCard title="Transmissão ao vivo" eyebrow="Player oficial" icon={<Video className="size-4" />}>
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
          <div className="flex aspect-video min-h-[240px] flex-col items-center justify-center gap-3 px-6 text-center">
            <div className="flex size-16 items-center justify-center rounded-full bg-primary/10 text-primary">
              <CirclePlay className="size-8" />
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
      <Button
        type="button"
        variant="outline"
        className="mt-4 w-full"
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
          className="min-w-0 flex-1"
        />
        <Button type="submit" size="sm" variant="secondary" disabled={!draftUrl.trim()}>
          <Link2 className="mr-1 size-3.5" /> Assistir
        </Button>
      </form>
      {validation && <p role="alert" className="mt-2 text-xs text-destructive">{validation}</p>}
      <p className="mt-3 text-[11px] leading-4 text-muted-foreground">
        A Twitch exige HTTPS, todos os domínios envolvidos no player e tamanho mínimo de 400 × 300 px.
        No Preview do Lovable, tente também abrir o site publicado diretamente.
        Se a transmissão continuar bloqueada, use <strong>Abrir oficial</strong>, pois algumas restrições vêm do navegador ou da plataforma.
      </p>
    </SectionCard>
  );
}

export function MatchLiveWorkspace({ match, tz }: { match: Match; tz: string }) {
  const favorites = useMatchFavorites();
  const elo = useQuery(eloReportQuery);
  const eloPrediction = elo.data?.predictions.find((p) => p.matchId === match.id);
  const isFavorite = favorites.settings.favoriteMatchIds.includes(match.id);
  const teamIds = useMemo(() => [match.team1_id, match.team2_id].filter((id): id is string => !!id),
    [match.team1_id, match.team2_id]);
  const maps = useQuery(matchMapsQuery(match.id));
  const rosters = useQuery(activeRostersQuery(teamIds));
  const stats = useQuery(teamStatisticsQuery(teamIds));
  const recent = useQuery(recentFinishedMatchesQuery);
  const fetchContext = useServerFn(getPandascoreMatchContext);
  const pandaContext = useQuery({
    queryKey: ["pandascore_match_context", match.id],
    queryFn: () => fetchContext({ data: { matchId: match.id } }),
    enabled: match.source_id === "pandascore",
    staleTime: 15 * 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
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
        });
      }
    }
    return [...collected.values()]
      .filter((game) => !match.scheduled_at || (game.scheduled_at && game.scheduled_at < match.scheduled_at))
      .sort((a, b) => (b.scheduled_at ?? "").localeCompare(a.scheduled_at ?? ""));
  }, [recent.data, pandaContext.data, match.scheduled_at, match.team1_id, match.team2_id]);
  const h2h = useMemo(() => finished.filter((m) =>
    !!match.team1_id && !!match.team2_id &&
    ((m.team1_id === match.team1_id && m.team2_id === match.team2_id)
    || (m.team1_id === match.team2_id && m.team2_id === match.team1_id))
  ).slice(0, 8), [finished, match.team1_id, match.team2_id]);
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
  const hasSeriesScore = match.team1_score != null && match.team2_score != null;
  const seriesScore = hasSeriesScore ? String(match.team1_score) + " : " + String(match.team2_score) : "VS";
  const awaitingLive = match.status === "upcoming" && !!match.scheduled_at && new Date(match.scheduled_at).getTime() <= Date.now();
  const status = awaitingLive ? "INÍCIO A CONFIRMAR" : statusLabel[match.status] || match.status;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">Dossiê investigativo · fontes verificáveis</p>
        <div className="flex flex-wrap items-center gap-2">
          {[match.team1, match.team2].map((team) =>
            team ? <Button key={team.id} type="button" size="sm"
              variant={favorites.settings.favoriteTeamIds.includes(team.id) ? "secondary" : "outline"}
              disabled={favorites.isPending} onClick={() => favorites.toggleTeam(team.id)}>
              {favorites.settings.favoriteTeamIds.includes(team.id) ? "★ " : "☆ "}
              {team.short_name ?? team.name}
            </Button> : null
          )}
          <Button type="button" variant={isFavorite ? "secondary" : "outline"} size="sm"
            disabled={favorites.isPending} onClick={() => favorites.toggleMatch(match.id)}>
            {isFavorite ? "★ Partida favorita" : "☆ Favoritar partida"}
          </Button>
        </div>
      </div>
      <Card className="overflow-hidden border-primary/15">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/20 px-4 py-3 text-xs">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Trophy className="size-4 text-primary" />
            <span className="font-semibold">{match.tournament?.name ?? "Torneio não informado"}</span>
            {match.format && <Badge variant="muted">{match.format}</Badge>}
            {match.is_lan != null && <Badge variant="muted">{match.is_lan ? "LAN" : "Online"}</Badge>}
          </div>
          <Badge variant={match.status === "live" ? "danger" : awaitingLive ? "warning" : match.status === "finished" ? "success" : "muted"}>
            {match.status === "live" && <Radio className="mr-1 size-3 animate-pulse" />}
            {status}
          </Badge>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 px-3 py-7 sm:gap-5 sm:px-6">
          <div className="flex min-w-0 flex-col items-center gap-2 text-center sm:flex-row sm:text-left">
            <TeamMark team={match.team1} />
            <h1 className="min-w-0 break-words text-base font-bold text-team-a sm:text-xl">
              {match.team1?.name ?? "A definir"}
            </h1>
          </div>
          <div className="flex flex-col items-center gap-1">
            <span className="text-xl font-bold tabular-nums sm:text-3xl">{seriesScore}</span>
            <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Série</span>
          </div>
          <div className="flex min-w-0 flex-col items-center gap-2 text-center sm:flex-row-reverse sm:text-right">
            <TeamMark team={match.team2} />
            <h1 className="min-w-0 break-words text-base font-bold text-team-b sm:text-xl">
              {match.team2?.name ?? "A definir"}
            </h1>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 border-t bg-muted/10 px-4 py-3 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1"><CalendarClock className="size-3.5" />
            {formatDateTime(match.scheduled_at, tz)}</span>
          <span className="inline-flex items-center gap-1"><Clock3 className="size-3.5" />
            Atualizado: {formatDateTime(match.fetched_at, tz)}</span>
          <span>Fonte: {escLabel(match.source_id)}</span>
          {match.source_url && (
            <a href={match.source_url} rel="noopener noreferrer" target="_blank"
              className="inline-flex items-center gap-1 text-primary hover:underline">
              Origem <ExternalLink className="size-3" />
            </a>
          )}
        </div>
      </Card>

      {pandaContext.isPending && match.source_id === "pandascore" && (
        <p className="text-xs text-muted-foreground">Consultando confrontos anteriores e jogadores na PandaScore…</p>
      )}
      {pandaContext.isError && (
        <p role="status" className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-xs text-warning">
          Não foi possível carregar os dados complementares: {pandaContext.error instanceof Error
            ? pandaContext.error.message : "Fonte temporariamente indisponível"}.
        </p>
      )}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(466px,0.9fr)]">
        <div className="min-w-0 space-y-5">
          <Tabs defaultValue="overview" className="min-w-0">
            <TabsList className="flex h-auto w-full justify-start gap-1 overflow-x-auto rounded-xl border bg-card p-1.5">
              <TabsTrigger value="overview">Resumo</TabsTrigger>
              <TabsTrigger value="maps">Mapas</TabsTrigger>
              <TabsTrigger value="players">Jogadores</TabsTrigger>
              <TabsTrigger value="h2h">Confrontos</TabsTrigger>
              <TabsTrigger value="model">Modelo</TabsTrigger>
            </TabsList>
            <TabsContent value="overview" className="space-y-4 pt-3">
              <SectionCard title="Panorama da partida" icon={<Swords className="size-4" />}>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-lg bg-muted/25 p-3">
                    <p className="text-xs text-muted-foreground">Formato</p>
                    <p className="mt-1 font-semibold">{match.format ?? "Não definido"}</p>
                  </div>
                  <div className="rounded-lg bg-muted/25 p-3">
                    <p className="text-xs text-muted-foreground">Situação</p>
                    <p className="mt-1 font-semibold">{status}</p>
                  </div>
                  <div className="rounded-lg bg-muted/25 p-3">
                    <p className="text-xs text-muted-foreground">Local</p>
                    <p className="mt-1 font-semibold">{match.is_lan === null ? "Não informado" : match.is_lan ? "LAN" : "Online"}</p>
                  </div>
                </div>
                {awaitingLive && (
                  <p className="mt-4 flex items-start gap-2 text-xs text-warning">
                    <Clock3 className="mt-0.5 size-4 shrink-0" />
                    O horário previsto já passou, mas a PandaScore ainda não confirmou o jogo como em andamento. A verificação automática tenta atualizar o status.
                  </p>
                )}
                {match.status === "live" && (
                  <p className="mt-4 flex items-start gap-2 text-xs text-muted-foreground">
                    <Radio className="mt-0.5 size-4 shrink-0 text-red-400" />
                    Placar da série conforme a última consulta à fonte. Rounds e kills exigem outra integração.
                  </p>
                )}
              </SectionCard>
              <SectionCard title="Comparativo de desempenho" icon={<Activity className="size-4" />}>
                {rate1 != null && rate2 != null ? (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-3 text-sm font-semibold">
                      <span className="truncate text-team-a">{match.team1?.name ?? "Equipe 1"}</span>
                      <span className="text-xs text-muted-foreground">Taxa de vitórias registrada</span>
                      <span className="truncate text-right text-team-b">{match.team2?.name ?? "Equipe 2"}</span>
                    </div>
                    <div className="grid grid-cols-[auto_1fr_auto] items-center gap-3">
                      <span className="text-sm font-bold tabular-nums">{formatPct(rate1, 0)}</span>
                      <div className="flex h-3 overflow-hidden rounded-full bg-muted">
                        <div className="h-full bg-team-a" style={{ width: String(rate1 * 100) + "%" }} />
                        <div className="ml-auto h-full bg-team-b" style={{ width: String(rate2 * 100) + "%" }} />
                      </div>
                      <span className="text-sm font-bold tabular-nums">{formatPct(rate2, 0)}</span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Amostras: {first?.matches_played} vs {second?.matches_played} partidas.
                      São estatísticas históricas da fonte, não probabilidades de vitória.
                    </p>
                  </div>
                ) : <Placeholder title="Estatísticas de equipes indisponíveis"
                  detail="A agenda já está conectada, mas ainda faltam registros estatísticos licenciados para comparar as equipes." />}
              </SectionCard>
              <SectionCard title="Forma recente" icon={<Activity className="size-4" />}>
                <FormStrip label={match.team1?.name ?? "Equipe 1"} teamId={match.team1_id} games={finished} />
                <div className="border-t" />
                <FormStrip label={match.team2?.name ?? "Equipe 2"} teamId={match.team2_id} games={finished} />
                <p className="mt-3 text-[11px] text-muted-foreground">W = vitória, L = derrota. Resultados finalizados da PandaScore ou do banco, sem odds.</p>
              </SectionCard>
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
            </TabsContent>

            <TabsContent value="players" className="space-y-4 pt-3">
              <SectionCard title="Elencos confirmados" icon={<Users className="size-4" />}>
                <div className="grid gap-4 sm:grid-cols-2">
                  {[match.team1, match.team2].map((team, i) => {
                    const teamId = i === 0 ? match.team1_id : match.team2_id;
                    const members = (rosters.data ?? []).filter((r) => r.team_id === teamId);
                    const publicPlayers = i === 0 ? pandaContext.data?.players.left ?? []
                      : pandaContext.data?.players.right ?? [];
                    return (
                      <div key={teamId || i} className="space-y-2">
                        <p className="border-b pb-2 text-sm font-semibold">{team?.name ?? "A definir"}</p>
                        {members.length ? members.map((member) => (
                          <div key={member.player_id} className="flex items-center justify-between gap-2 rounded-md bg-muted/20 px-3 py-2">
                            <span className="text-sm">{member.player?.nickname ?? "Jogador"}</span>
                            <span className="text-xs text-muted-foreground">
                              {member.is_standin ? "Stand-in" : member.role ?? "Titular"}
                            </span>
                          </div>
                        )) : publicPlayers.length ? publicPlayers.map((player) => (
                          <div key={player.id} className="flex items-center gap-2 rounded-md bg-muted/20 px-3 py-2">
                            {player.imageUrl && (
                              <img alt="" src={player.imageUrl} loading="lazy" className="size-7 rounded-full object-cover" />
                            )}
                            <span className="text-sm">{player.nickname}</span>
                          </div>
                        )) : <p className="py-4 text-xs text-muted-foreground">
                          {pandaContext.isFetching ? "Consultando elenco…" : "Elenco não disponível pela fonte."}
                        </p>}
                      </div>
                    );
                  })}
                </div>
              </SectionCard>
              <Placeholder title="Estatísticas individuais ainda indisponíveis"
                detail="Kills, ADR, KAST e rating aparecerão após integrar uma fonte autorizada de estatísticas de jogadores." />
            </TabsContent>

            <TabsContent value="h2h" className="space-y-4 pt-3">
              <SectionCard title="Histórico de confrontos diretos" icon={<Swords className="size-4" />}>
                <HeadToHead matches={h2h} tz={tz} />
              </SectionCard>
              <SectionCard title="Últimos resultados registrados" icon={<Clock3 className="size-4" />}>
                <FormStrip label={match.team1?.name ?? "Equipe 1"} teamId={match.team1_id} games={finished} />
                <div className="border-t" />
                <FormStrip label={match.team2?.name ?? "Equipe 2"} teamId={match.team2_id} games={finished} />
              </SectionCard>
            </TabsContent>

            <TabsContent value="model" className="space-y-4 pt-3">
              <SectionCard title="Modelo Elo série v1" icon={<Activity className="size-4" />}>
                {eloPrediction?.sufficientData ? (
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
                      Avaliações cronológicas disponíveis: {elo.data?.evaluation.count ?? 0}.
                      Não é uma previsão registrada ou um sinal de aposta.
                    </p>
                  </div>
                ) : <Placeholder title="Ainda não há base para estimar a partida"
                  detail="O Elo exige 50 séries históricas e ao menos cinco resultados para cada equipe. Importe dados anteriores pela Administração." />}
              </SectionCard>
            </TabsContent>
          </Tabs>
        </div>

        <div className="min-w-0 space-y-4">
          <StreamPanel key={match.id} matchId={match.id} />
          <SectionCard title="Comparativo das equipes" eyebrow="Dados competitivos" icon={<Activity className="size-4" />}>
            <div className="mb-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-sm">
              <div className="flex items-center gap-2">
                <TeamMark team={match.team1} size="small" />
                <span className="truncate font-semibold">{match.team1?.short_name ?? match.team1?.name ?? "Equipe 1"}</span>
              </div>
              <span className="text-xs text-muted-foreground">VS</span>
              <div className="flex items-center justify-end gap-2">
                <span className="truncate text-right font-semibold">{match.team2?.short_name ?? match.team2?.name ?? "Equipe 2"}</span>
                <TeamMark team={match.team2} size="small" />
              </div>
            </div>
            {rate1 != null && rate2 != null ? (
              <div className="space-y-2">
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>Vitórias: {formatPct(rate1, 0)}</span><span>Vitórias: {formatPct(rate2, 0)}</span>
                </div>
                <div className="flex h-2 gap-1 overflow-hidden rounded-full bg-muted">
                  <div className="rounded-l-full bg-primary" style={{ width: String(rate1 * 100) + "%" }} />
                  <div className="ml-auto rounded-r-full bg-sky-400" style={{ width: String(rate2 * 100) + "%" }} />
                </div>
              </div>
            ) : <p className="text-xs text-muted-foreground">Taxas de vitória ainda não disponíveis pela fonte conectada.</p>}
          </SectionCard>
          <SectionCard title="Map pool" icon={<MapIcon className="size-4" />}>
            <MapPool mapIds={mapIds} rows={mapStatRows} team1Id={match.team1_id} team2Id={match.team2_id} compact />
          </SectionCard>
          <SectionCard title="Forma recente" icon={<Activity className="size-4" />}>
            <FormStrip label={match.team1?.name ?? "Equipe 1"} teamId={match.team1_id} games={finished} />
            <div className="border-t" />
            <FormStrip label={match.team2?.name ?? "Equipe 2"} teamId={match.team2_id} games={finished} />
          </SectionCard>
          <SectionCard title="Head to head" icon={<Swords className="size-4" />}>
            <HeadToHead matches={h2h.slice(0, 3)} tz={tz} />
          </SectionCard>
          <div className="flex items-start gap-2 rounded-lg border border-primary/20 bg-primary/5 p-3 text-xs text-muted-foreground">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
            Os dados vêm do banco e da fonte identificada. A página consulta atualizações a cada 30 segundos enquanto está aberta.
          </div>
        </div>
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
