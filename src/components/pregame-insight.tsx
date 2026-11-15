import { fmtHoursBr } from "@/lib/engine/evidence-coverage";
import { PUBLICATION_LABEL, publicationState, publicationTitle } from "@/lib/publication-state";
import { evidenceAxes } from "@/lib/evidence-axes";
import { Link as LinkIcon, Sparkles, TrendingUp, Scale, TriangleAlert } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { PregameInsight } from "@/lib/engine/pregame";
import { CoveragePanel } from "@/components/coverage-panel";
import { BotPickSignal } from "@/components/bot-pick-signal";
import { botPickVisual, type BotPickVisual } from "@/lib/bot-pick-presentation";
import { RedFlagsDetail } from "@/components/red-flag-chips";
import { FactSource } from "@/components/fact-source";
import { TeamNewsBlock } from "@/components/team-news-block";
import { DEFAULT_TZ, formatDate, formatDateTime } from "@/lib/format";
import { VENUE_LABEL } from "@/lib/engine/evidence-coverage";
import { FORM_MIN_SERIES, MODERATE_MIN_RECENT, MODERATE_MIN_SERIES } from "@/lib/engine/transparent-assessment";
import { AGREEMENT_MIN } from "@/lib/engine/agreement-gate";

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
  if(!qualified||(qualified.kind!=="ml"&&qualified.kind!=="ensemble"&&qualified.kind!=="lean"))return false;
  if(!assessment||assessment.kind!=="recorded_model")return false;
  if(qualified.percent==null||!Number.isFinite(qualified.percent))return false;
  const p=side==="team1"?assessment.probability1:assessment.probability2;
  // Compare at the 0.1-point precision both boxes display.
  return Math.round(qualified.percent*10)!==Math.round(p*1000);
}

const PS="PandaScore · resultados oficiais";
const loadText=(n:number|undefined)=>n===undefined?"—":n+(n===1?" série":" séries");

/** Source and date of every dossier fact (Analista Esportivo v1). `computedAt` is the
 * server clock of the dossier: the date of checks that found nothing and of the agenda
 * read. Dossiers cached before the change lack it and fall back to the red flags' as-of. */
export function dossierFactDates(insight:PregameInsight,tz:string){
  const d=insight.evidenceDates;
  const checkedAt=d?.computedAt??insight.redFlags?.asOf??null;
  const at=(iso:string|null|undefined)=>formatDateTime(iso,tz);
  const checked=checkedAt?"verificado em "+at(checkedAt):"data da verificação não gravada";
  return {
    checkedAt,checked,
    computed:checkedAt?"calculado em "+at(checkedAt):checked,
    resultsUntil:d?.formUntil?"resultados até "+at(d.formUntil):checked,
    fixtureRead:d?.fixtureReadAt?"lido em "+at(d.fixtureReadAt):checked,
    vrs:insight.rankingDate?"edição de "+formatDate(insight.rankingDate,tz):null,
    model:{source:"7x Intelligence · "+(d?.modelVersion??"modelo registrado"),
      date:d?.modelRecordedAt?"gravado em "+at(d.modelRecordedAt):checked},
  };
}

const pctBr=(x:number)=>(Math.round(x*1000)/10).toLocaleString("pt-BR",{maximumFractionDigits:1})+"%";
/** A forecast found but not used (audit Z4 `modelGap`): it is not "no recorded Elo" (review 2026-11-14). */
const eloUnusable=(insight:PregameInsight)=>insight.modelGap==="integrity_failed"||insight.modelGap==="invalid_probability";

/** No usable Elo forecast: one found that failed the pre-game check, a short history (R15, same cut as
 * `assessPregame`) or a model that did not run. Never "não é falta de dados" for a team with almost no
 * series, and it speaks of the Elo alone, so it never denies a recorded ML/ensemble pick (review 2026-11-14). */
export function eloAbsentText(insight:PregameInsight):string{
  if(eloUnusable(insight))return "A previsão Elo encontrada "+(insight.modelGap==="integrity_failed"
    ?"não passou na checagem pré-jogo (horário ou times)":"tem probabilidade inválida")+" e não foi usada: o Elo não avaliou a vantagem.";
  return Math.min(insight.form1.played,insight.form2.played)<MODERATE_MIN_SERIES
    ?"Histórico curto e sem previsão Elo registrada: o Elo não tem base para apontar a vantagem de um lado."
    :"Sem previsão Elo registrada: o Elo não avaliou a vantagem (o histórico das equipes existe).";
}

/** The Elo's part of the "why" text when it backs no pick (reviews 2026-11-14): the agreement gate (a real
 * disagreement, or the ensemble on the same side below AGREEMENT_MIN), a recorded Elo of >= 60% blocked
 * by the sample gates or the ranking (`eloBlock`), a forecast without enough edge, or no usable Elo. */
export function eloNoPickText(insight:PregameInsight,team1Name?:string,team2Name?:string):string{
  const g=insight.agreementGate,a=insight.assessment;
  if(g?.removed)return typeof g.ensembleSide==="number"&&g.ensembleSide>=.5
    ?"O ensemble dá só "+pctBr(g.ensembleSide)+" ao lado do Elo (mínimo "+Math.round(AGREEMENT_MIN*100)+"%): o filtro de concordância retira o palpite do Elo."
    :"O Elo e o ensemble discordam sobre o lado: o Elo não sustenta um palpite.";
  if(a?.kind==="recorded_model"){
    if(a.eloBlock){
      const name=a.probability1>=a.probability2?team1Name:team2Name;
      return "O Elo registrado dá "+pctBr(Math.max(a.probability1,a.probability2))+" para "+(name??"um lado")+", mas "+
        (a.eloBlock==="short_sample"?"o histórico é curto para um palpite (mínimo de "+MODERATE_MIN_SERIES+" séries por equipe e "+
          MODERATE_MIN_RECENT+" nos últimos 90 dias).":"o ranking Valve recente contradiz fortemente esse lado: o Elo não sustenta um palpite.");
    }
    return "O Elo registrado não deu a nenhum lado vantagem suficiente para um palpite.";
  }
  return eloAbsentText(insight);
}

/** Why the list of reasons is empty (reviews of audit Z4, R29): the real cause, never "faltam dados"
 * when the data exist. The list holds only the Elo side's case, so it is also empty under a pick
 * recorded by the ML or the ensemble: the text then names that model and speaks of the Elo alone,
 * never "no side has a case" under a recorded pick (review 2026-11-14). `pickBasis` = basis of the
 * recorded pick shown above, null without one. */
export function noStrengthText(insight:PregameInsight,pickBasis:string|null=null,team1Name?:string,team2Name?:string):string{
  const elo=eloNoPickText(insight,team1Name,team2Name);
  if(pickBasis==="ml")return "O palpite registrado vem do modelo de Machine Learning, que não lista fatores por equipe. "+elo;
  if(pickBasis==="ensemble")return "O palpite registrado vem do ensemble de modelos, que não lista fatores por equipe. "+elo;
  if(pickBasis==="lean")return "O palpite registrado é uma inclinação (regra p11): o jogo tem odd e está nos tiers S, 1, 2 ou 3, mas nenhum modelo passou dos limiares de confiança. "+elo;
  if(pickBasis)return "Palpite registrado antes do jogo (acima); a análise atual não lista fatores desta equipe.";
  return elo;
}

/** Compact, data-derived editorial report. Does not invoke generative AI or odds. */
export function PregameInsightPanel({insight,team1Name,team2Name,tz=DEFAULT_TZ,kickoffMs,priceReadFailed=false}:{
  insight:PregameInsight;team1Name:string;team2Name:string;tz?:string;
  /** Kickoff of the fixture, for the publication state (audit Z3). Unknown = generic "no pick" text. */
  kickoffMs?:number;priceReadFailed?:boolean;
}){
  const qualified=botPickVisual({insight,team1:team1Name,team2:team2Name,live:Boolean(insight.isLiveAnalysis),eligible:true});
  const hasPick=Boolean(qualified);
  // p11 lean (2026-11-15, owner report): a lean is a pick, never "qualificado" (R25). Its label says what
  // "baixa confiança" means: the models see a balanced match, not a lack of data.
  const isLean=qualified?.kind==="lean";
  // Audit Z3: without a recorded pick the header says WHY (waiting for the window / the record, failed
  // odds read, or which kind of recorded abstention), never a blanket "Skippar".
  const pub=publicationState({hasPick,applicable:true,kickoffMs:kickoffMs??NaN,now:Date.now(),
    ledger:insight.ledgerState,read:true,loading:false,priceReadFailed});
  const pubLabel=pub==="pick"?null:pub==="not_applicable"?"Skippar":PUBLICATION_LABEL[pub];
  const pubTitle=pub==="pick"||pub==="not_applicable"?null:publicationTitle(pub,insight.ledgerState);
  const candidateSide=insight.assessment?.botViews.find(v=>v.mode==="ai")?.side??null;
  const candidateTeam=candidateSide==="team1"?team1Name:candidateSide==="team2"?team2Name:null;
  const anyForm=insight.form1.played>0||insight.form2.played>0;
  const pickSide=insight.frozenBotPick?.side??(qualified?.name===team1Name?"team1":"team2");
  const otherModel=eloDiffersFromPick(qualified,insight.assessment,pickSide);
  const f=dossierFactDates(insight,tz);
  const cal=insight.calendarContext;
  const agendaRead=insight.evidenceDates?.agendaIncluded!==false;
  const assessmentFact=!insight.assessment?null:insight.assessment.kind==="recorded_model"?f.model
    :insight.assessment.kind==="neutral"?{source:PS,date:f.resultsUntil}
    :{source:"7x · índice de forma sobre "+PS,date:f.resultsUntil};
  return <Card className="overflow-hidden border-primary/25">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-primary/5 px-3 py-2">
      <h2 className="flex items-center gap-2 text-xs font-bold">
        <Sparkles className="size-4 text-primary"/> Análise pré-jogo
      </h2>
      <Badge variant={isLean?"info":hasPick?"warning":"muted"} title={isLean?"Inclinação da regra p11: o jogo tem odd, mas os modelos veem um confronto equilibrado (abaixo dos limiares de confiança). Não é falta de dados.":pubTitle??undefined}>
        {isLean?"Inclinação":hasPick?"Palpite qualificado":pubLabel}</Badge>
    </div>
    <div className="space-y-3 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-bold">
          {hasPick?<TrendingUp className="size-4 text-primary"/>:
            insight.type==="balanced"?<Scale className="size-4 text-muted-foreground"/>:
            <TriangleAlert className="size-4 text-muted-foreground"/>}
          {isLean?"Inclinação do 7x · jogo equilibrado":hasPick?"Palpite Qualificado por 7x":pubLabel}
        </h3>
        {/* No % in the header: the pick box below shows the one recorded % (designer review 2026-11-09). */}
      </div>
      {qualified ? <div data-fact="pick" className="rounded-md border border-[#39FF88]/35 bg-[#39FF88]/[0.06] p-2.5">
        <BotPickSignal visual={qualified}/>
        <FactSource className="mt-1" source="7x · palpite pré-jogo"
          date={insight.frozenBotPick?.recordedAt?"gravado em "+formatDateTime(insight.frozenBotPick.recordedAt,tz):f.computed}/>
      </div> : <div data-fact="pick">
        {pubTitle&&<p data-publication="" className="text-xs font-medium leading-5">{pubTitle}</p>}
        {/* R18 / review of audit Z3: without a recorded pick the summary never calls a model side a
            "palpite" ("palpite moderado em X"): a candidate is named as a candidate. */}
        <p className="text-xs leading-5 text-muted-foreground">{candidateTeam
          ?"7x Intelligence AI: candidato do modelo em "+candidateTeam+" (não registrado). Não é palpite oficial: só conta o palpite registrado com odd verificada."
          :insight.reason}</p>
        <FactSource source="7x · regras do palpite" date={f.computed}/>
      </div>}
      {/* Audit Z4: the five axes stay apart (coverage, integrity, choice evidence, edge, publication). */}
      <dl data-axes="" className="grid gap-1 rounded-md border border-border/60 p-2.5 text-[11px]">
        {evidenceAxes(insight,hasPick?"palpite registrado":(pubTitle??pubLabel??"—")).map(ax=><div key={ax.id} data-axis={ax.id} className="grid grid-cols-[8.5rem_1fr] gap-2">
          <dt className="font-semibold text-muted-foreground">{ax.label}</dt><dd className="min-w-0">{ax.value}</dd>
        </div>)}
      </dl>
      {insight.assessment&&<>
        <div data-fact="assessment" className="rounded-md border border-primary/25 bg-primary/5 p-3">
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
              :"Sem estimativa: "+(eloUnusable(insight)?"a previsão Elo encontrada não foi usada":"nenhuma previsão Elo registrada")+
                (Math.min(insight.form1.played,insight.form2.played)<FORM_MIN_SERIES
                ?" e histórico curto demais para comparar a forma (menos de "+FORM_MIN_SERIES+" séries de uma equipe). Não interpretar como 50/50."
                :" e a forma recente não separa as equipes. Não interpretar como 50/50.")}
          </p>
          {assessmentFact&&<FactSource source={assessmentFact.source} date={assessmentFact.date}/>}
        </div>
        {!hasPick && <div className="grid gap-2">
          {insight.assessment.botViews.filter(bot=>bot.mode==="ai").map(bot=><div key={bot.mode}
            data-fact="bot_view" className="rounded-md border bg-muted/10 p-2.5">
            <p className="text-[11px] font-semibold">{bot.label}</p>
            {/* Policy p8 / audit Z3: a side the models have but the ledger has NOT recorded is a
                candidate, never a pick ("PALPITE:" used to label it). */}
            <p className="mt-1 text-xs font-medium">
              {bot.side?"Candidato do modelo (não registrado): ":""}
              {bot.side==="team1"?team1Name:bot.side==="team2"?team2Name:"Sem lado"}
            </p>
            {bot.side&&<p className="text-[10px] font-semibold text-warning">
              Não é palpite oficial: só conta o palpite registrado com odd verificada (a partir de 3 h antes).
            </p>}
            {!bot.side&&insight.assessment?.kind==="recorded_model"&&<p className="text-[10px] font-semibold text-warning">
              Com os modelos disponíveis, nenhum lado passou os limites do palpite; a IA não inventa confiança.
            </p>}
            {!bot.side&&insight.assessment?.kind!=="recorded_model"&&<p className="text-[10px] font-semibold text-warning">
              {eloAbsentText(insight)}
            </p>}
            <p className="mt-1 text-[10px] leading-4 text-muted-foreground">
              {bot.evidence[0]}
            </p>
            <FactSource source="7x · regras do palpite" date={f.computed}/>
          </div>)}
        </div>}
      </>}
      {insight.coverage&&<CoveragePanel m={insight.coverage} team1Name={team1Name} team2Name={team2Name}
        tz={tz} checkedAt={f.checkedAt} rankingDate={insight.rankingDate}/>}
      {cal&&
        <div data-fact="agenda" className="rounded-md border border-primary/20 bg-primary/5 p-3">
          <p className="mb-2 text-xs font-semibold">Agenda real e confrontos repetidos</p>
          <div className="grid grid-cols-2 gap-2 text-[11px] text-muted-foreground">
            {[{n:team1Name,t:cal.team1},{n:team2Name,t:cal.team2}].map(({n,t})=><div key={n}>
              <p className="truncate font-medium text-foreground">{n}</p>
              <p>Descanso: {t.hoursSincePrevious==null?"sem partida nos 30 dias anteriores":fmtHoursBr(t.hoursSincePrevious)+" desde a última partida registrada"}</p>
              <p>Carga 48 h: {loadText(t.last48h)}</p>
              <p>24h anteriores: {t.last24h} jogos · 7 dias: {t.last7d} jogos</p>
            </div>)}
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">
            Encontros na última semana: {cal.meetings7d}.
            Isso descreve o calendário, mas não prova cansaço ou vantagem tática.
          </p>
          <FactSource className="mt-1" source={agendaRead?"PandaScore · resultados + agenda das 48h anteriores (exceto canceladas)":PS}
            date={agendaRead&&f.checkedAt?"agenda lida em "+formatDateTime(f.checkedAt,tz)+" · "+f.resultsUntil:f.resultsUntil}/>
        </div>}
      {insight.redFlags&&<RedFlagsDetail report={insight.redFlags} team1Name={team1Name} team2Name={team2Name} tz={tz}/>}
      <div data-fact="venue" className="rounded-md border border-border/60 p-3">
        <h4 className="text-xs font-semibold">Local do evento: <span className={insight.venue?.type?"text-foreground":"text-muted-foreground"}>
          {insight.venue?.type?VENUE_LABEL[insight.venue.type]:"não encontrado"}</span></h4>
        <p className="mt-1 text-[11px] text-muted-foreground">Contexto descritivo: não altera o palpite.</p>
        <FactSource source={insight.venue?.type?insight.venue.source+(insight.venue.liquipediaTitle?" ("+insight.venue.liquipediaTitle+")":""):"PandaScore e Liquipedia sem informação para este torneio"}
          date={insight.venue?.observedAt?"lido em "+formatDateTime(insight.venue.observedAt,tz):f.checked}/>
      </div>
      {insight.matchImportance&&<div data-fact="importance" className="rounded-md border border-border/60 p-3">
        <h4 className="text-xs font-semibold">Importância da partida: <span className={insight.matchImportance.level==="decisiva"?"text-destructive":insight.matchImportance.level==="alta"?"text-warning":"text-muted-foreground"}>{insight.matchImportance.level}</span></h4>
        <p className="mt-1 text-[11px] text-muted-foreground">{insight.matchImportance.reasons.join(" · ")}. Contexto descritivo: ainda não altera a probabilidade.</p>
        <FactSource source="PandaScore · fase e tier" date={f.fixtureRead}/>
      </div>}
      {insight.teamNews&&<TeamNewsBlock news={insight.teamNews} alerts={insight.newsAlerts??[]}
        team1Name={team1Name} team2Name={team2Name} tz={tz}/>}
      {anyForm&&<div data-fact="form" className="space-y-1">
        <div className="grid grid-cols-2 gap-2">
          <FormLine name={team1Name} {...insight.form1}/>
          <FormLine name={team2Name} {...insight.form2}/>
        </div>
        <FactSource source={PS+" · últimas 10 séries"} date={f.resultsUntil}/>
      </div>}
      {anyForm&&<div className="grid grid-cols-2 gap-2 text-[10px] text-muted-foreground">
        {[{name:team1Name,form:insight.form1},{name:team2Name,form:insight.form2}].map(({name,form})=>(
          <div key={name} data-fact="trend" className="space-y-1 rounded-md border border-border/60 px-2.5 py-2">
            <p className="truncate font-medium text-foreground">{name}</p>
            <p>30 dias: {form.last30Days.wins}V em {form.last30Days.played} jogos</p>
            <p>90 dias: {form.last90Days.wins}V em {form.last90Days.played} jogos</p>
            <p>Tendência: {form.trend==="up"?"Melhora":form.trend==="down"?"Queda":
              form.trend==="stable"?"Estável":"Amostra insuficiente"}</p>
            <FactSource source={PS} date={f.resultsUntil}/>
          </div>
        ))}
      </div>}
      <div className="grid gap-2 sm:grid-cols-2">
        <details open data-fact="strengths" className="rounded-md border border-success/20 bg-success/5">
          <summary className="min-h-11 sm:min-h-0 cursor-pointer px-2.5 py-2 text-[11px] font-semibold">
            Por que esta equipe pode vencer?
          </summary>
          <ul className="space-y-1.5 border-t border-success/20 px-3 py-2 text-[11px] leading-5 text-muted-foreground">
            {insight.strengths.length?
              insight.strengths.map((line,i)=><li key={i}>{line}</li>):
              <li>{noStrengthText(insight,hasPick?insight.frozenBotPick?.basis??"recorded":null,team1Name,team2Name)}</li>}
          </ul>
          <FactSource className="px-3 pb-2" source={PS} date={f.resultsUntil}/>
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
          {insight.rank1&&insight.rank2&&<span data-fact="vrs">
            Valve VRS: #{insight.rank1.position} x #{insight.rank2.position}
            <FactSource source="Valve VRS" date={f.vrs??f.checked}/>
          </span>}
          {insight.h2h.total>0&&<span data-fact="h2h">
            H2H: {insight.h2h.team1Wins}–{insight.h2h.team2Wins} ({insight.h2h.total} jogos)
            <FactSource source="PandaScore · confrontos diretos" date={f.resultsUntil}/>
          </span>}
        </div>}
      {insight.rankingSource&&<a href={insight.rankingSource} target="_blank"
        rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 text-[11px] text-primary hover:underline sm:min-h-0">
        <LinkIcon className="size-3"/> Conferir classificação oficial Valve
      </a>}
      <details data-fact="evidence" className="rounded-md border border-border/60 bg-background/30">
        <summary className="min-h-11 sm:min-h-0 cursor-pointer px-2.5 py-2 text-[11px] font-medium">
          Fundamentos da análise
        </summary>
        <div className="space-y-1.5 border-t px-2.5 py-2">
          {insight.evidence.length
            ?insight.evidence.map((line,i)=><p key={i} className="text-[11px] leading-5 text-muted-foreground">{line}</p>)
            :<p className="text-[11px] text-muted-foreground">Ainda não existem indicadores suficientes confirmados nas fontes conectadas.</p>}
          <FactSource source={PS+(f.vrs?" + Valve VRS":"")+(cal?" + agenda":"")}
            date={f.resultsUntil+(f.vrs?" · VRS "+f.vrs:"")}/>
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
