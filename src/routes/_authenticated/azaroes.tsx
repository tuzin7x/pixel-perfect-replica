import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { AlertCircle, ArrowUpRight, Target } from "lucide-react";
import { AppShell, PageHeader } from "@/components/app-shell";
import { NoticeBar } from "@/components/status";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { eloReportQuery, matchesQuery } from "@/lib/queries";
import { formatDateTime, formatPct } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/azaroes")({
  head: () => ({ meta: [{ title: "Detector de azarões — CS2 Intelligence" }] }),
  loader: ({ context }) => Promise.all([
    context.queryClient.ensureQueryData(eloReportQuery),
    context.queryClient.ensureQueryData(matchesQuery),
  ]),
  component: Underdogs,
});

function Underdogs() {
  const { data: report } = useSuspenseQuery(eloReportQuery);
  const { data: matches } = useSuspenseQuery(matchesQuery);
  const byId = new Map(matches.map((m) => [m.id, m]));
  const ranked = report.predictions
    .filter((p) => p.sufficientData)
    .map((p) => {
      const isFirstLower = p.probability1 < 0.5;
      return {
        p, match: byId.get(p.matchId),
        outsiderId: isFirstLower ? p.team1.id : p.team2.id,
        outsiderProbability: Math.min(p.probability1, p.probability2),
        ratingGap: Math.abs(p.ratingDifference),
      };
    })
    .filter((p) => p.match && p.outsiderProbability >= 0.28 && p.outsiderProbability < 0.5)
    .sort((a,b) => b.outsiderProbability - a.outsiderProbability);

  return <AppShell>
    <PageHeader eyebrow="Modelo verificável" title="Detector de azarões"
      description="Possíveis surpresas calculadas pelo Elo histórico, de forma independente das odds."/>
    <div className="mb-6"><NoticeBar>
      <strong>Surpresa possível não significa aposta de valor.</strong> Um azarão é simplesmente o time de menor probabilidade no Elo. O modelo não considera odds, escalações em tempo real ou mapas específicos.
    </NoticeBar></div>
    <div className="mb-5 grid gap-3 sm:grid-cols-3">
      <Card className="p-4"><p className="text-2xl font-semibold tabular-nums">{ranked.length}</p><p className="text-xs text-muted-foreground">Confrontos com surpresa plausível</p></Card>
      <Card className="p-4"><p className="text-2xl font-semibold tabular-nums">{report.finishedCount}</p><p className="text-xs text-muted-foreground">Resultados usados pelo ranking</p></Card>
      <Card className="p-4"><p className="text-2xl font-semibold tabular-nums">{report.evaluation.count}</p><p className="text-xs text-muted-foreground">Previsões testadas cronologicamente</p></Card>
    </div>
    {report.evaluation.count < 20 && <div className="mb-5"><NoticeBar tone="warning">
      A amostra de validação ainda é pequena. Os percentuais, quando disponíveis, são estimativas exploratórias, não recomendações.
    </NoticeBar></div>}
    {ranked.length ? <div className="grid gap-4 lg:grid-cols-2">
      {ranked.map(({p,match,outsiderId,outsiderProbability,ratingGap}) => {
        if (!match) return null;
        const outsiderName = outsiderId === match.team1_id ? match.team1?.name : match.team2?.name;
        return <Link key={match.id} to="/partidas/$matchId" params={{matchId:match.id}}
          className="block rounded-xl border bg-card p-5 transition-colors hover:border-primary/50">
          <div className="mb-3 flex items-center justify-between gap-3">
            <Badge variant="warning"><Target className="mr-1 size-3"/> Possível surpresa</Badge>
            <span className="text-xs text-muted-foreground">{formatDateTime(match.scheduled_at)}</span>
          </div>
          <h2 className="text-base font-semibold">{match.team1?.name ?? "A definir"} <span className="text-muted-foreground">vs</span> {match.team2?.name ?? "A definir"}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{match.tournament?.name ?? "Torneio não informado"}</p>
          <div className="mt-5 flex items-center justify-between gap-3 rounded-lg bg-muted/25 p-3">
            <div><p className="text-xs text-muted-foreground">Azarão pelo Elo</p><p className="font-semibold text-primary">{outsiderName ?? "Equipe"}</p></div>
            <p className="text-xl font-bold tabular-nums">{formatPct(outsiderProbability, 1)}</p>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">Diferença de ratings: {Math.round(ratingGap)} pontos. Amostra: {p.team1.games} e {p.team2.games} partidas.</p>
          <span className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-primary">Abrir dossiê <ArrowUpRight className="size-3.5"/></span>
        </Link>;
      })}
    </div> : <Card className="flex flex-col items-center gap-3 p-10 text-center">
      <AlertCircle className="size-7 text-muted-foreground"/>
      <p className="font-semibold">Sem azarões identificáveis com os dados atuais</p>
      <p className="max-w-md text-sm text-muted-foreground">
        Precisamos de resultados encerrados suficientes e pelo menos cinco partidas para cada equipe. Importe o histórico na Administração, sem fabricar probabilidades.
      </p>
    </Card>}
  </AppShell>;
}
