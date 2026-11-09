import {NEWS_ALERT_LABELS} from "@/lib/engine/news-alerts";
import { fmtHoursBr } from "@/lib/engine/evidence-coverage";
import { Link as LinkIcon, Sparkles, TrendingUp, Scale, TriangleAlert } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { PregameInsight } from "@/lib/engine/pregame";
import { CoveragePanel } from "@/components/coverage-panel";
import { BotPickSignal } from "@/components/bot-pick-signal";
import { botPickVisual, type BotPickVisual } from "@/lib/bot-pick-presentation";
import { RedFlagsDetail } from "@/components/red-flag-chips";
import { DEFAULT_TZ } from "@/lib/format";
import { VENUE_LABEL } from "@/lib/engine/evidence-coverage";

function FormLine({name,wins,losses,played}:{
  name:string;wins:number;losses:number;played:number;
}){
  return <div className="flex min-w-0 items-center justify-between gap-2 rounded-md bg-muted/15 px-2.5 py-2">
    <span className="min-w-0 truncate text-[11px] font-semibold" title={name}>{name}</span>
    <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
      {played? <><span className="text-success">{wins}V</span> · {losses}D</>:"Sem jogos"}
    </span>
  </div>;
}

/** True when the pick box above shows an ML/ensemble % for a side and the recorded
 * Elo below gives a different % for that same side: the Elo line must then say it is
 * another model, so two different numbers are never read as the same estimate
 * (designer review 2026-11-09). Display only; never changes a number or a side. */
export function eloDiffersFromPick(qualified:BotPickVisual|null,
  assessment:PregameInsight["assessment"],side:"team1"|"team2"):boolean{
  if(!qualified||(qualified.kind!=="ml"&&qualified.kind!=="ensemble"))return false;
  if(!assessment||assessment.kind!=="recorded_model")return false;
  if(qualified.percent==null||!Number.isFinite(qualified.percent))return false;
  const p=side==="team1"?assessment.probability1:assessment.probability2;
  // Compare at the 0.1-point precision both boxes display.
  return Math.round(qualified.percent*10)!==Math.round(p*1000);
}

/** Compact, data-derived editorial report. Does not invoke generative AI or odds. */
export function PregameInsightPanel({insight,team1Name,team2Name,tz=DEFAULT_TZ}:{
  insight:PregameInsight;team1Name:string;team2Name:string;tz?:string;
}){
  const qualified=botPickVisual({insight,team1:team1Name,team2:team2Name,live:Boolean(insight.isLiveAnalysis),eligible:true});
  const hasPick=Boolean(qualified);
  const isModel=insight.type==="model" && insight.probability1!==null;
  const anyForm=insight.form1.played>0||insight.form2.played>0;
  const pickSide=insight.frozenBotPick?.side??(qualified?.name===team1Name?"team1":"team2");
  const otherModel=eloDiffersFromPick(qualified,insight.assessment,pickSide);
  return <Card className="overflow-hidden border-primary/25">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-primary/5 px-3 py-2">
      <h2 className="flex items-center gap-2 text-xs font-bold">
        <Sparkles className="size-4 text-primary"/> Análise pré-jogo
      </h2>
      <Badge variant={hasPick?"warning":"muted"}>{hasPick?"Palpite qualificado":"Skippar"}</Badge>
    </div>
    <div className="space-y-3 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-bold">
          {hasPick?<TrendingUp className="size-4 text-primary"/>:
            insight.type==="balanced"?<Scale className="size-4 text-muted-foreground"/>:
            <TriangleAlert className="size-4 text-muted-foreground"/>}
          {hasPick?"Palpite Qualificado por 7x":"Skippar"}
        </h3>
        {/* No % in the header: the pick box below shows the one recorded % (designer review 2026-11-09). */}
      </div>
      {qualified ? <div className="rounded-md border border-[#39FF88]/35 bg-[#39FF88]/[0.06] p-2.5">
        <BotPickSignal visual={qualified}/>
      </div> : <p className="text-xs leading-5 text-muted-foreground">{insight.reason}</p>}
      {insight.assessment&&<>
        <div className="rounded-md border border-primary/25 bg-primary/5 p-3">
          <div className="mb-2 flex items-center justify-between gap-3 text-xs">
            <span className="min-w-0 truncate font-semibold">{team1Name}</span>
            <span data-elo-other-model={otherModel?"":undefined}
              className={"font-mono font-bold tabular-nums "+(otherModel?"text-muted-foreground":"text-primary")}>
              {insight.assessment.kind==="neutral"?"Sem estimativa":
                insight.assessment.kind==="preliminary"?"Viés preliminar · sem %":
                (100*insight.assessment.probability1).toFixed(1).replace(".", ",")+"% / "+
                (100*insight.assessment.probability2).toFixed(1).replace(".", ",")+"%"}
            </span>
            <span className="min-w-0 truncate text-right font-semibold">{team2Name}</span>
          </div>
          {(insight.assessment.kind==="recorded_model"||insight.assessment.kind==="exploratory_form")&&
            <div className="flex h-1.5 overflow-hidden rounded-full bg-team-b/40">
              <div className="h-full bg-team-a transition-all"
                style={{width:(insight.assessment.probability1*100)+"%"}}/>
            </div>}
          <p className="mt-2 text-[10px] leading-4 text-muted-foreground">
            {otherModel
              ?"Elo registrado: outro modelo, não é o % do palpite acima."
              :insight.assessment.kind==="recorded_model"
              ?insight.assessment.validatedModel
                ?"Estimativa de modelo registrada e validada com evidência temporal."
                :"Estimativa Elo registrada antes do jogo, ainda não validada prospectivamente."
              :insight.assessment.kind==="exploratory_form"
              ?"Índice exploratório de forma recente, não calibrado e não validado como probabilidade."
              :insight.assessment.kind==="preliminary"
              ?"Estimativa preliminar (1–2 séries por equipe): só indica um viés, sem percentual; não validada nem calibrada."
              :"Dados insuficientes: sem percentual confiável. Não interpretar como 50/50."}
          </p>
        </div>
        {!hasPick && <div className="grid gap-2">
          {insight.assessment.botViews.filter(bot=>bot.mode==="ai").map(bot=><div key={bot.mode}
            className="rounded-md border bg-muted/10 p-2.5">
            <p className="text-[11px] font-semibold">{bot.label}</p>
            <p className="mt-1 text-xs font-medium">
              {bot.side?"PALPITE: ":""}
              {bot.side==="team1"?team1Name:bot.side==="team2"?team2Name:"Skippar"}
            </p>
            {!bot.side&&<p className="text-[10px] font-semibold text-warning">
              A IA não escolhe um time sem dados suficientes; não inventa confiança.
            </p>}
            <p className="mt-1 text-[10px] leading-4 text-muted-foreground">
              {bot.evidence[0]}
            </p>
          </div>)}
        </div>}
      </>}
      {insight.coverage&&<CoveragePanel m={insight.coverage} team1Name={team1Name} team2Name={team2Name}/>}
      {insight.calendarContext?.hasScheduleEvidence&&
        <div className="rounded-md border border-primary/20 bg-primary/5 p-3">
          <p className="mb-2 text-xs font-semibold">Agenda real e confrontos repetidos</p>
          <div className="grid grid-cols-2 gap-2 text-[11px] text-muted-foreground">
            <div>
              <p className="truncate font-medium text-foreground">{team1Name}</p>
              <p>24h anteriores: {insight.calendarContext.team1.last24h} jogos</p>
              <p>7 dias: {insight.calendarContext.team1.last7d} jogos</p>
              <p>Última partida registrada: {insight.calendarContext.team1.hoursSincePrevious==null?"—":fmtHoursBr(insight.calendarContext.team1.hoursSincePrevious)+" atrás"}</p>
            </div>
            <div>
              <p className="truncate font-medium text-foreground">{team2Name}</p>
              <p>24h anteriores: {insight.calendarContext.team2.last24h} jogos</p>
              <p>7 dias: {insight.calendarContext.team2.last7d} jogos</p>
              <p>Última partida registrada: {insight.calendarContext.team2.hoursSincePrevious==null?"—":fmtHoursBr(insight.calendarContext.team2.hoursSincePrevious)+" atrás"}</p>
            </div>
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">
            Encontros na última semana: {insight.calendarContext.meetings7d}.
            Isso descreve o calendário, mas não prova cansaço ou vantagem tática.
          </p>
        </div>}
      {insight.redFlags&&<RedFlagsDetail report={insight.redFlags} team1Name={team1Name} team2Name={team2Name} tz={tz}/>}
      <div className="rounded-md border border-border/60 p-3">
        <h4 className="text-xs font-semibold">Local do evento: <span className={insight.venue?.type?"text-foreground":"text-muted-foreground"}>
          {insight.venue?.type?VENUE_LABEL[insight.venue.type]:"não encontrado"}</span></h4>
        <p className="mt-1 text-[11px] text-muted-foreground">
          Fonte: {insight.venue?.type?insight.venue.source+(insight.venue.liquipediaTitle?" ("+insight.venue.liquipediaTitle+")":""):"PandaScore e Liquipedia sem informação para este torneio"}. Contexto descritivo: não altera o palpite.
        </p>
      </div>
      {insight.matchImportance&&<div className="rounded-md border border-border/60 p-3">
        <h4 className="text-xs font-semibold">Importância da partida: <span className={insight.matchImportance.level==="decisiva"?"text-destructive":insight.matchImportance.level==="alta"?"text-warning":"text-muted-foreground"}>{insight.matchImportance.level}</span></h4>
        <p className="mt-1 text-[11px] text-muted-foreground">{insight.matchImportance.reasons.join(" · ")}. Contexto descritivo: ainda não altera a probabilidade.</p>
      </div>}
      {insight.newsContext&&<div className="rounded-md border border-border/60 p-3">
        <h4 className="text-xs font-semibold">Notícias e contexto do cenário CS2</h4>
        <p className="mt-1 text-[10px] text-muted-foreground">
          {insight.newsContext.note} Manchetes e posts não confirmam alterações de elenco,
          lesões, escalações ou condições de jogo por si só.
        </p>
        {(insight.newsAlerts?.length??0)>0&&
          <ul className="mt-2 space-y-1" aria-label="Alertas das notícias">
            {insight.newsAlerts!.map(a=><li key={a.url} className={"rounded border px-2 py-1 text-[11px] "+
              (a.risk?"border-warning/40 bg-warning/10 text-warning":"border-sky-400/30 bg-sky-500/10 text-sky-200")}>
              <b>{a.risk?"⚠ ":"ℹ "}{NEWS_ALERT_LABELS[a.kind]}{a.team?` · ${a.team}`:""}:</b>{" "}
              <a href={a.url} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:underline">{a.title}</a>
            </li>)}
            <li className="text-[10px] text-muted-foreground">Alertas automáticos por palavras-chave da manchete: confira a fonte. Não alteram o palpite registrado; processo de integridade não é acusação.</li>
          </ul>}
        {insight.newsContext.sources.length>0&&
          <ul className="mt-2 space-y-2">
            {insight.newsContext.sources.map(source=><li key={source.url}
              className="text-[11px] leading-4">
              <a href={source.url} target="_blank" rel="noopener noreferrer"
                className="font-medium text-primary underline underline-offset-4">
                {source.title}
              </a>
              <span className="ml-2 text-muted-foreground">
                {new URL(source.url).hostname}
              </span>
            </li>)}
          </ul>}
      </div>}
      {anyForm&&<div className="grid grid-cols-2 gap-2">
        <FormLine name={team1Name} {...insight.form1}/>
        <FormLine name={team2Name} {...insight.form2}/>
      </div>}
      {anyForm&&<div className="grid grid-cols-2 gap-2 text-[10px] text-muted-foreground">
        {[{name:team1Name,form:insight.form1},{name:team2Name,form:insight.form2}].map(({name,form})=>(
          <div key={name} className="space-y-1 rounded-md border border-border/60 px-2.5 py-2">
            <p className="truncate font-medium text-foreground">{name}</p>
            <p>30 dias: {form.last30Days.wins}V em {form.last30Days.played} jogos</p>
            <p>90 dias: {form.last90Days.wins}V em {form.last90Days.played} jogos</p>
            <p>Tendência: {form.trend==="up"?"Melhora":form.trend==="down"?"Queda":
              form.trend==="stable"?"Estável":"Amostra insuficiente"}</p>
          </div>
        ))}
      </div>}
      <div className="grid gap-2 sm:grid-cols-2">
        <details open className="rounded-md border border-success/20 bg-success/5">
          <summary className="min-h-11 sm:min-h-0 cursor-pointer px-2.5 py-2 text-[11px] font-semibold">
            Por que esta equipe pode vencer?
          </summary>
          <ul className="space-y-1.5 border-t border-success/20 px-3 py-2 text-[11px] leading-5 text-muted-foreground">
            {insight.strengths.length?
              insight.strengths.map((line,i)=><li key={i}>{line}</li>):
              <li>Faltam dados para sustentar uma vantagem estatística.</li>}
          </ul>
        </details>
        <details open className="rounded-md border border-warning/20 bg-warning/5">
          <summary className="min-h-11 sm:min-h-0 cursor-pointer px-2.5 py-2 text-[11px] font-semibold">
            Como a previsão pode falhar?
          </summary>
          <ul className="space-y-1.5 border-t border-warning/20 px-3 py-2 text-[11px] leading-5 text-muted-foreground">
            {insight.risks.map((line,i)=><li key={i}>{line}</li>)}
          </ul>
        </details>
      </div>
      {(insight.rank1||insight.rank2||insight.h2h.total>0)&&
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
          {insight.rank1&&insight.rank2&&<span>
            Valve VRS: #{insight.rank1.position} x #{insight.rank2.position}
            {insight.rankingDate?" · "+insight.rankingDate:""}
          </span>}
          {insight.h2h.total>0&&<span>
            H2H: {insight.h2h.team1Wins}–{insight.h2h.team2Wins} ({insight.h2h.total} jogos)
          </span>}
        </div>}
      {insight.rankingSource&&<a href={insight.rankingSource} target="_blank"
        rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 text-[11px] text-primary hover:underline sm:min-h-0">
        <LinkIcon className="size-3"/> Conferir classificação oficial Valve
      </a>}
      <details className="rounded-md border border-border/60 bg-background/30">
        <summary className="min-h-11 sm:min-h-0 cursor-pointer px-2.5 py-2 text-[11px] font-medium">
          Fundamentos da análise
        </summary>
        <div className="space-y-1.5 border-t px-2.5 py-2">
          {insight.evidence.length
            ?insight.evidence.map((line,i)=><p key={i} className="text-[11px] leading-5 text-muted-foreground">{line}</p>)
            :<p className="text-[11px] text-muted-foreground">Ainda não existem indicadores suficientes confirmados nas fontes conectadas.</p>}
        </div>
      </details>
      <p className="text-[10px] leading-4 text-muted-foreground">
        Análises independentes de odds. Percentuais sem modelo validado são apenas índices
        exploratórios de resultados anteriores. Notícias são links para checagem, não
        modificam a probabilidade sem evidência histórica verificável.
      </p>
    </div>
  </Card>;
}
