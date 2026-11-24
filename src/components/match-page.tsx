import { Link } from "@tanstack/react-router";
import { FinalReportCard } from "@/features/terminal/components/final-report-card";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { EmptyState } from "@/components/status";
import { MatchLiveWorkspace, MoreOnDemand } from "@/components/match-live-workspace";
import { AwpyMatchReport } from "@/components/awpy-match-report";
import { MapStatsPanel } from "@/components/map-stats-panel";
import { PlayerFormPanel } from "@/components/player-form-panel";
import { currentUserQuery, matchQuery } from "@/lib/queries";
import { DEFAULT_TZ } from "@/lib/format";
import { useLiveStatus } from "@/lib/use-live-status";

/**
 * The match page. It lives outside the route file (performance v2, 2026-11-10) so the server
 * can render this same component, with the visitor's own RLS reads, as the first paint of
 * /partidas/<id> (`lib/first-paint`); the route file only passes the id.
 */
export function MatchPageView({ matchId }: { matchId: string }) {
  const { data: match } = useSuspenseQuery(matchQuery(matchId));
  const { data: me } = useQuery(currentUserQuery);
  const tz = me?.profile?.timezone ?? DEFAULT_TZ;
  const liveStatus = useLiveStatus(Boolean(me?.isAdmin), matchId);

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
      {/* Final report of the bot when the game ended (owner 2026-11-24: "quando clicar aparece o relatório"). */}
      {me?.isAdmin && match.status !== "upcoming" && <div className="mb-3 empty:hidden"><FinalReportCard matchId={match.id} /></div>}
      <MatchLiveWorkspace match={match} tz={tz} staff={Boolean(me?.isAdmin)} />
      {me?.id&&match.team1&&match.team2&&<div className="mt-3"><MoreOnDemand label="Estatísticas de jogos anteriores (mapas e jogadores)">
        <MapStatsPanel matchId={match.id} team1={match.team1.name} team2={match.team2.name} tz={tz}/>
        <PlayerFormPanel matchId={match.id} team1={match.team1.name} team2={match.team2.name}/>
      </MoreOnDemand></div>}
      {match.status==="finished"&&<AwpyMatchReport matchId={match.id}/>}
    </AppShell>
  );
}
