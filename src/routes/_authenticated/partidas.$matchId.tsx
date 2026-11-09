import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { EmptyState } from "@/components/status";
import { MatchLiveWorkspace } from "@/components/match-live-workspace";
import { AwpyMatchReport } from "@/components/awpy-match-report";
import { ArenaPickPanel } from "@/components/arena-pick-panel";
import { AiPickExplainer } from "@/components/ai-pick-explainer";
import { MapStatsPanel } from "@/components/map-stats-panel";
import { PlayerFormPanel } from "@/components/player-form-panel";
import { currentUserQuery, matchQuery } from "@/lib/queries";
import { DEFAULT_TZ } from "@/lib/format";
import { useLiveStatus } from "@/lib/use-live-status";
import { displayMatchStatus } from "@/lib/match-status";

export const Route = createFileRoute("/_authenticated/partidas/$matchId")({
  head: () => ({
    meta: [
      { title: "Central da partida — 7x Intelligence" },
      { name: "description", content: "Partida de CS2 com transmissão, placar, mapas, forma e confrontos." },
      { property: "og:title", content: "Central da partida — 7x Intelligence" },
      { property: "og:description", content: "Informações competitivas de CS2 com fontes verificáveis." },
    ],
  }),
  loader: ({ context, params }) => context.queryClient.ensureQueryData(matchQuery(params.matchId)),
  component: MatchPage,
});

function MatchPage() {
  const { matchId } = Route.useParams();
  const { data: match } = useSuspenseQuery(matchQuery(matchId));
  const { data: me } = useQuery(currentUserQuery);
  const tz = me?.profile?.timezone ?? DEFAULT_TZ;
  const liveStatus = useLiveStatus(Boolean(me?.isAdmin), matchId);
  const scheduledMs = match?.scheduled_at ? Date.parse(match.scheduled_at) : NaN;
  const nearStart = match?.status === "upcoming" && Number.isFinite(scheduledMs)
    && scheduledMs <= Date.now()+15*60_000 && scheduledMs >= Date.now()-6*60*60_000;
  const citoEligible = (match && displayMatchStatus(match) === "live") || nearStart;

  if (!match) {
    return (
      <AppShell>
        <EmptyState
          title="Partida não encontrada"
          description="O jogo pode ter sido removido ou o link está incorreto."
          action={<Link to="/painel" className="text-sm text-primary">Voltar ao painel</Link>}
        />
      </AppShell>
    );
  }

  return (
    <AppShell wide>
      <Link to="/painel"
        className="mb-3 inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground sm:min-h-0">
        <ArrowLeft className="size-4" /> Voltar às partidas
      </Link>
      {me?.isAdmin && liveStatus.isError && (
        <p role="status" className="mb-3 rounded-md border border-warning/30 bg-warning/5 p-3 text-xs text-warning">
          Atualização do status ao vivo indisponível: {liveStatus.error instanceof Error ? liveStatus.error.message : "consulte a Administração"}.
        </p>
      )}
      <MatchLiveWorkspace match={match} tz={tz} showCito={Boolean(me?.id && citoEligible)} />
      {me?.id&&match.status!=="finished"&&<AiPickExplainer matchId={match.id}/>}
      {me?.id&&match.team1&&match.team2&&<MapStatsPanel matchId={match.id} team1={match.team1.name} team2={match.team2.name} tz={tz}/>}
      {me?.id&&match.team1&&match.team2&&<PlayerFormPanel matchId={match.id} team1={match.team1.name} team2={match.team2.name}/>}
      {me?.id&&<ArenaPickPanel match={match} tz={tz}/>}
      {match.status==="finished"&&<AwpyMatchReport matchId={match.id}/>}
    </AppShell>
  );
}
