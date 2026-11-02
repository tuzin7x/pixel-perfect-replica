import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { EmptyState } from "@/components/status";
import { MatchLiveWorkspace } from "@/components/match-live-workspace";
import { currentUserQuery, matchQuery } from "@/lib/queries";
import { DEFAULT_TZ } from "@/lib/format";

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
      <MatchLiveWorkspace match={match} tz={tz} />
    </AppShell>
  );
}
