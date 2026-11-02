import type { ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { EmptyState, NotBuilt, SectionTitle } from "@/components/status";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { currentUserQuery, matchQuery } from "@/lib/queries";
import { DEFAULT_TZ, formatDateTime } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/partidas/$matchId")({
  head: () => ({
    meta: [
      { title: "Partida — CS2 Intelligence" },
      { name: "description", content: "Análise detalhada da partida: elencos, mapas, desempenho e previsão." },
      { property: "og:title", content: "Partida — CS2 Intelligence" },
      { property: "og:description", content: "Análise detalhada da partida de CS2." },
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
        <EmptyState title="Partida não encontrada" description="Ela pode ter sido removida ou o link está incorreto." action={<Link to="/painel" className="text-sm text-primary">Voltar ao painel</Link>} />
      </AppShell>
    );
  }

  return (
    <AppShell>
      <Link to="/painel" className="mb-6 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Painel
      </Link>

      <Card className="relative mb-8 overflow-hidden p-6 md:p-8">
        <div className="absolute inset-x-0 top-0 h-1 bg-versus" />
        <div className="mb-6 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>{match.tournament?.name ?? "Torneio não informado"}</span>
          {match.format && <Badge variant="muted">{match.format}</Badge>}
          {match.is_lan != null && <Badge variant="muted">{match.is_lan ? "LAN" : "Online"}</Badge>}
          <span className="tabular">{formatDateTime(match.scheduled_at, tz)}</span>
        </div>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4">
          <h1 className="truncate text-2xl font-bold text-team-a md:text-4xl">{match.team1?.name ?? "A definir"}</h1>
          <span className="tabular text-lg text-muted-foreground">
            {match.status === "finished" ? `${match.team1_score ?? "-"} : ${match.team2_score ?? "-"}` : "VS"}
          </span>
          <h1 className="truncate text-right text-2xl font-bold text-team-b md:text-4xl">{match.team2?.name ?? "A definir"}</h1>
        </div>
        <div className="mt-6 flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
          <span>Fonte: {match.source_id ?? "—"}</span>
          <span>Coletado em: {formatDateTime(match.fetched_at, tz)}</span>
          {match.source_url && (
            <a href={match.source_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-info">
              Ver origem <ExternalLink className="size-3" />
            </a>
          )}
        </div>
      </Card>

      <div className="grid gap-8 lg:grid-cols-2">
        <Block title="Probabilidade de vitória e resultado projetado"><NotBuilt stage={4} what="Modelo de probabilidades" /></Block>
        <Block title="Projeção por mapa e vetos"><NotBuilt stage={5} what="Análise por mapa" /></Block>
        <Block title="Elencos"><NotBuilt stage={2} what="Importação de elencos" /></Block>
        <Block title="Desempenho recente e confrontos diretos"><NotBuilt stage={3} what="Comparação estatística" /></Block>
        <Block title="Por que esta equipe pode vencer?"><NotBuilt stage={4} what="Fatores da previsão" /></Block>
        <Block title="Como a previsão pode falhar?"><NotBuilt stage={4} what="Riscos e incertezas" /></Block>
      </div>
    </AppShell>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <SectionTitle title={title} />
      {children}
    </section>
  );
}
