import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Medal, TrendingUp } from "lucide-react";
import { AppShell, PageHeader } from "@/components/app-shell";
import { NoticeBar } from "@/components/status";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { eloReportQuery, matchesQuery } from "@/lib/queries";
import { formatPct } from "@/lib/format";
import { useMatchFavorites } from "@/lib/use-favorites";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/ranking")({
  head: () => ({ meta: [{ title: "Ranking Elo — CS2 Intelligence" }] }),
  loader: ({ context }) => Promise.all([
    context.queryClient.ensureQueryData(eloReportQuery),
    context.queryClient.ensureQueryData(matchesQuery),
  ]),
  component: Ranking,
});

function Ranking() {
  const { data: report } = useSuspenseQuery(eloReportQuery);
  const { data: matches } = useSuspenseQuery(matchesQuery);
  const favorites = useMatchFavorites();
  const names = new Map<string, { name: string; logo: string | null }>();
  for (const match of matches) {
    if (match.team1) names.set(match.team1.id, { name: match.team1.name, logo: match.team1.logo_url });
    if (match.team2) names.set(match.team2.id, { name: match.team2.name, logo: match.team2.logo_url });
  }

  return <AppShell>
    <PageHeader eyebrow="Inteligência quantitativa" title="Ranking Elo de CS2"
      description="Força estimada a partir de séries encerradas reais, sem odds e sem favoritos do mercado."/>
    <div className="mb-6 grid gap-3 sm:grid-cols-3">
      <Card className="p-4"><p className="text-2xl font-bold tabular-nums">{report.finishedCount}</p><p className="text-xs text-muted-foreground">Séries históricas verificadas</p></Card>
      <Card className="p-4"><p className="text-2xl font-bold tabular-nums">{report.teams.length}</p><p className="text-xs text-muted-foreground">Equipes classificadas</p></Card>
      <Card className="p-4"><p className="text-2xl font-bold tabular-nums">{report.evaluation.count}</p><p className="text-xs text-muted-foreground">Previsões avaliadas sem olhar o futuro</p></Card>
    </div>
    {report.finishedCount < 50 && (
      <div className="mb-5"><NoticeBar tone="warning">
        Histórico insuficiente para previsões confiáveis. Importe mais resultados no painel Administração antes de usar o ranking para comparar partidas.
      </NoticeBar></div>
    )}
    <Card className="overflow-hidden">
      <div className="flex items-center gap-2 border-b p-4">
        <Medal className="size-4 text-primary"/><h2 className="font-semibold">Classificação por força estimada</h2>
      </div>
      {report.teams.length === 0 ? (
        <p className="p-6 text-sm text-muted-foreground">Não existem partidas encerradas suficientes para classificar equipes. Nenhuma classificação fictícia será exibida.</p>
      ) : (
        <div className="divide-y">
          {report.teams.map((t, index) => {
            const team = names.get(t.id);
            return <div key={t.id} className="grid grid-cols-[2rem_minmax(0,1fr)_auto_auto] items-center gap-3 px-4 py-3">
              <span className="text-xs tabular-nums text-muted-foreground">{index + 1}</span>
              <div className="flex min-w-0 items-center gap-2">
                {team?.logo && /^https:\/\//.test(team.logo) &&
                  <img src={team.logo} className="size-8 object-contain" alt="" loading="lazy"/>}
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{team?.name ?? "Equipe " + t.id.slice(0,8)}</p>
                  <p className="text-[11px] text-muted-foreground">{t.games} jogos · {t.wins} V / {t.losses} D</p>
                </div>
              </div>
              <span className="text-sm font-semibold tabular-nums">{Math.round(t.rating)}</span>
              <div className="flex items-center gap-2">
                <Badge variant={t.games >= 5 ? "success" : "warning"}>{t.games >= 5 ? "Amostra" : "Poucos jogos"}</Badge>
                <Button size="sm" variant="outline" disabled={favorites.isPending}
                  onClick={() => favorites.toggleTeam(t.id)}>
                  {favorites.settings.favoriteTeamIds.includes(t.id) ? "★ Seguindo" : "☆ Seguir"}
                </Button>
              </div>
            </div>;
          })}
        </div>
      )}
    </Card>
    <div className="mt-5 rounded-xl border p-4 text-xs leading-6 text-muted-foreground">
      <div className="mb-1 flex items-center gap-2 font-semibold text-foreground"><TrendingUp className="size-4 text-primary"/> Como funciona?</div>
      Todos começam em Elo 1500, com K=24. Vitórias/derrotas atualizam os ratings cronologicamente, considerando a força do adversário. Cada série conta como um resultado. Isso não representa desempenho por mapa, elenco atualizado nem certeza sobre a próxima partida.
      <p className="mt-2">Backtest walk-forward: {report.evaluation.count
        ? "Brier " + report.evaluation.brier?.toFixed(4) + " · acerto " + formatPct(report.evaluation.accuracy)
        : "ainda sem amostra suficiente"}.</p>
      <Link className="mt-2 inline-block text-primary hover:underline" to="/historico">Ver metodologia e validação</Link>
    </div>
  </AppShell>;
}
