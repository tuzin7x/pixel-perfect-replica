import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { EmptyState } from "@/components/status";
import { MatchLiveWorkspace } from "@/components/match-live-workspace";
import { currentUserQuery, matchQuery } from "@/lib/queries";
import { DEFAULT_TZ } from "@/lib/format";
import { useLiveStatus } from "@/lib/use-live-status";
import { CitoTestPanel } from "@/components/cito-test-panel";

export const Route = createFileRoute("/_authenticated/partidas/$matchId")({
  head: () => ({
    meta: [
      { title: "Central da partida — CS2 Intelligence" },
      { name: "description", content: "Partida de CS2 com transmissão, placar, mapas, forma e confrontos." },
      { property: "og:title", content: "Central da partida — CS2 Intelligence" },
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
    <AppShell>
      <Link to="/painel"
        className="mb-5 inline-flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground">
        <ArrowLeft className="size-4" /> Voltar às partidas
      </Link>
      {me?.isAdmin && liveStatus.isError && (
        <p role="status" className="mb-3 rounded-md border border-warning/30 bg-warning/5 p-3 text-xs text-warning">
          Atualização do status ao vivo indisponível: {liveStatus.error instanceof Error ? liveStatus.error.message : "consulte a Administração"}.
        </p>
      )}
      {me?.isAdmin && match.status === "live" && (
        <details className="mb-5 rounded-xl border border-primary/25 bg-card/50">
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-primary">
            <span className="mr-2">●</span>Ver rounds, placar detalhado, jogadores e vetos (CitoAPI privada)
          </summary>
          <div className="border-t p-3">
            <CitoTestPanel
              compact
              suggestedTeams={[match.team1?.name ?? "Equipe 1", match.team2?.name ?? "Equipe 2"]}
            />
          </div>
        </details>
      )}
      <MatchLiveWorkspace match={match} tz={tz} />
    </AppShell>
  );
}
