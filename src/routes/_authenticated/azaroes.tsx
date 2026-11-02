import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertCircle, ArrowUpRight, Target, Scale } from "lucide-react";
import { AppShell, PageHeader } from "@/components/app-shell";
import { NoticeBar } from "@/components/status";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { eloReportQuery, matchesQuery } from "@/lib/queries";
import { getValveRanking } from "@/lib/valve-ranking.functions";
import { analyzeUnderdogCandidates } from "@/lib/engine/underdogs";
import { formatDateTime, formatPct } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/azaroes")({
  head:()=>({meta:[{title:"Detector de azarões — CS2 Intelligence"}]}),
  loader:({context})=>Promise.all([
    context.queryClient.ensureQueryData(eloReportQuery),
    context.queryClient.ensureQueryData(matchesQuery),
  ]),
  component:Underdogs,
});

function Underdogs(){
  const {data:report}=useSuspenseQuery(eloReportQuery);
  const {data:matches}=useSuspenseQuery(matchesQuery);
  const fn=useServerFn(getValveRanking);
  const vrs=useQuery({
    queryKey:["valve_vrs_global_official"],queryFn:()=>fn(),
    staleTime:6*60*60_000,refetchOnWindowFocus:false,retry:1,
  });
  const candidates=analyzeUnderdogCandidates({
    fixtures:matches.map(m=>({
      id:m.id,status:m.status,scheduledAt:m.scheduled_at,
      team1Id:m.team1_id,team2Id:m.team2_id,
      team1Name:m.team1?.name??null,team2Name:m.team2?.name??null,
    })),
    predictions:report.predictions.map(p=>({
      matchId:p.matchId,probability1:p.probability1,
      sufficientData:p.sufficientData,team1Games:p.team1.games,team2Games:p.team2.games,
    })),
    ranking:vrs.data??null,
  });
  const byId=new Map(matches.map(m=>[m.id,m]));
  const contrary=candidates.filter(p=>p.kind==="model_contradicts_valve");
  const competitive=candidates.filter(p=>p.kind==="competitive_underdog");

  return <AppShell>
    <PageHeader eyebrow="Análise independente" title="Detector de azarões"
      description="Identifica equipes pior posicionadas no ranking Valve que possuem fundamentos quantitativos para surpreender."/>
    <div className="mb-5"><NoticeBar>
      <strong>Sem odds na previsão.</strong> O ranking Valve identifica qual equipe é a menos cotada por posição;
      o cálculo Elo é separado e não usa rankings Valve ou odds para estimar probabilidades.
      Quando o modelo favorece o lado pior ranqueado, isso aparece como sinal contrário ao ranking.
      Um palpite não é uma garantia nem uma recomendação de aposta.
    </NoticeBar></div>
    <div className="mb-5 grid gap-3 sm:grid-cols-3">
      <Card className="p-4"><p className="text-2xl font-semibold tabular-nums">{contrary.length}</p>
        <p className="text-xs text-muted-foreground">Azarões favorecidos pelo modelo</p></Card>
      <Card className="p-4"><p className="text-2xl font-semibold tabular-nums">{competitive.length}</p>
        <p className="text-xs text-muted-foreground">Surpresas competitivas</p></Card>
      <Card className="p-4"><p className="text-2xl font-semibold tabular-nums">{report.evaluation.count}</p>
        <p className="text-xs text-muted-foreground">Avaliações cronológicas Elo</p></Card>
    </div>
    {vrs.isError&&<div className="mb-5"><NoticeBar tone="warning">
      Ranking Valve indisponível agora. Não classificamos equipes como azarões sem a referência oficial.
    </NoticeBar></div>}
    {report.evaluation.count<20&&<div className="mb-5"><NoticeBar tone="warning">
      A base de avaliação ainda é pequena. Quando houver probabilidades, trate-as como exploratórias.
    </NoticeBar></div>}
    {candidates.length?<div className="grid gap-3 lg:grid-cols-2">
      {candidates.map(p=>{
        const match=byId.get(p.matchId);
        if(!match)return null;
        return <Link key={p.matchId} to="/partidas/$matchId" params={{matchId:p.matchId}}
          className="block rounded-xl border bg-card p-4 transition-colors hover:border-primary/50">
          <div className="mb-3 flex items-center justify-between gap-2">
            <Badge variant={p.kind==="model_contradicts_valve"?"success":"warning"}>
              {p.kind==="model_contradicts_valve"
                ?<><Target className="mr-1 size-3"/> Modelo contraria ranking</>
                :<><Scale className="mr-1 size-3"/> Surpresa possível</>}
            </Badge>
            <span className="text-xs text-muted-foreground">{formatDateTime(match.scheduled_at)}</span>
          </div>
          <p className="text-sm font-semibold">{match.team1?.name??"A definir"} vs {match.team2?.name??"A definir"}</p>
          <p className="mt-1 truncate text-xs text-muted-foreground">{match.tournament?.name??"Campeonato a confirmar"}</p>
          <div className="mt-3 flex items-center justify-between gap-2 rounded-md bg-muted/20 p-3">
            <div className="min-w-0">
              <p className="text-[11px] text-muted-foreground">Azarão pela posição Valve</p>
              <p className="truncate font-semibold text-primary">{p.teamName}</p>
              <p className="text-[11px] text-muted-foreground">VRS #{p.valvePosition} x #{p.opponentPosition}</p>
            </div>
            <div className="text-right">
              <p className="text-xl font-bold tabular-nums">{formatPct(p.probability,1)}</p>
              <p className="text-[10px] text-muted-foreground">Modelo Elo</p>
            </div>
          </div>
          <p className="mt-3 text-xs leading-5 text-muted-foreground">{p.summary}
            {" "}Histórico do modelo: {p.sample1} e {p.sample2} resultados por equipe.</p>
          <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-primary">
            Ver análise completa <ArrowUpRight className="size-3.5"/>
          </span>
        </Link>;
      })}
    </div>:<Card className="flex flex-col items-center gap-3 p-8 text-center">
      <AlertCircle className="size-7 text-muted-foreground"/>
      <p className="font-semibold">{vrs.isPending?"Conferindo ranking oficial…":"Sem azarões verificáveis no momento"}</p>
      <p className="max-w-lg text-sm text-muted-foreground">
        Para comparar um azarão ao favorito do ranking, precisamos das duas equipes no Valve VRS
        e de probabilidades Elo com histórico suficiente. O site não inventa posições nem percentuais.
      </p>
    </Card>}
  </AppShell>;
}
