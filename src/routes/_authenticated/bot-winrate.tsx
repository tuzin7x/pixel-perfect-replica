import {useMemo,useState} from "react";
import { MarketRealityBanner } from "@/components/market-reality-banner";
import {createFileRoute,Link} from "@tanstack/react-router";
import {useQuery} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {BarChart3,BrainCircuit,ChevronRight,Database,Eye,
  Gavel,RefreshCw,ShieldCheck,TrendingDown,TrendingUp,UserCheck} from "lucide-react";
import {Area,AreaChart,ResponsiveContainer,CartesianGrid,XAxis,YAxis,Tooltip} from "recharts";
import {AppShell} from "@/components/app-shell";
import {Card} from "@/components/ui/card";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {EvidenceBars} from "@/components/evidence-bars";
import {cn} from "@/lib/utils";
import {getBotWinrateDashboard,type BotPeriod,type BotHistoryRow,
  type BotStatusFilter} from "@/lib/bot-winrate.functions";
import type {BotMode} from "@/lib/engine/bot-winrate";
import {FormatBreakdown} from "@/components/format-breakdown";
import {BotResearchHistory} from "@/components/bot-research-history";
import {BotPickSignal} from "@/components/bot-pick-signal";
import {PregameOpinionHistory} from "@/components/pregame-opinion-history";
import {getPregameOpinionHistory} from "@/lib/pregame-opinions.functions";
import {PostgameReportPanel} from "@/components/postgame-report-panel";
import {BotWinrateSummary} from "@/components/bot-winrate-summary";
import {IntegrationHealthPanel} from "@/components/integration-health-panel";
import {realPnlSeries,oddsNote} from "@/lib/bot-winrate-view";
import {ModelShadowPanel} from "@/components/model-shadow-panel";
import {ShadowProspectivePanel} from "@/components/shadow-prospective-panel";
import {EloProspectivePanel} from "@/components/elo-prospective-panel";

export const Route=createFileRoute("/_authenticated/bot-winrate")({
  head:()=>({
    meta:[{title:"Bot WinRate | 7x Intelligence"},
      {name:"description",content:"Desempenho auditável do 7x Intelligence AI: todos os palpites pré-jogo, winrate por formato e operações com odds."},
      {property:"og:title",content:"Bot WinRate | 7x Intelligence"},
      {property:"og:description",content:"Palpites registrados antes do jogo, liquidados só com resultado oficial."},
      {property:"og:type",content:"website"},{name:"twitter:card",content:"summary"}],
  }),
  component:BotWinratePage,
});

const MODES:[BotMode,string][]=[["ai","7x Intelligence AI"],["analyst","Analista (legado)"]];
const PERIODS:[BotPeriod,string][]=[["7d","7d"],["30d","30d"],["90d","90d"],["all","Tudo"]];
const STATUS_FILTERS:[BotStatusFilter,string][]=[
  ["all","Todos"],["pending","Pendentes"],["won","Vitórias"],["lost","Derrotas"],["void","Anulados"]];
const units=(n:number,d=2)=>Number.isFinite(n)?
  (n>0?"+":"")+n.toLocaleString("pt-BR",{minimumFractionDigits:d,maximumFractionDigits:d})+"u":"—";
const pct=(n:number|null)=>n===null?"—":(n*100).toLocaleString("pt-BR",{minimumFractionDigits:1,maximumFractionDigits:1})+"%";
const fmtDate=(v:string|null)=>v?new Intl.DateTimeFormat("pt-BR",{timeZone:"America/Sao_Paulo",
  day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}).format(new Date(v)):"—";
const OUTCOME={
  won:{name:"Vitória",variant:"success" as const,bar:"bg-success"},
  lost:{name:"Derrota",variant:"danger" as const,bar:"bg-destructive"},
  pending:{name:"Pendente",variant:"muted" as const,bar:"bg-muted-foreground/40"},
  void:{name:"Anulado",variant:"warning" as const,bar:"bg-warning/70"},
};

function Kpi({label,value,hint,tone}:{label:string;value:string;hint?:string;tone?:"pos"|"neg"|undefined}){
  return <div className="rounded-xl border border-border/70 bg-card/70 p-3.5">
    <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
    <p className={cn("mt-1 font-mono text-xl font-bold tabular-nums sm:text-2xl",
      tone==="pos"&&"text-success",tone==="neg"&&"text-destructive")}>{value}</p>
    {hint&&<p className="mt-0.5 text-[10px] leading-4 text-muted-foreground">{hint}</p>}
  </div>;
}
function LedgerTile({icon:Icon,label,value,note,accent}:{icon:typeof Gavel;label:string;value:string;note:string;accent?:boolean}){
  return <div className={cn("flex items-start gap-3 rounded-xl border p-3",
    accent?"border-primary/40 bg-primary/5":"border-border/70 bg-card/50")}>
    <Icon className={cn("mt-0.5 size-4 shrink-0",accent?"text-primary":"text-muted-foreground")}/>
    <div className="min-w-0">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="font-mono text-lg font-bold tabular-nums">{value}</p>
      <p className="text-[10px] leading-4 text-muted-foreground">{note}</p>
    </div>
  </div>;
}

function PickRow({pick}:{pick:BotHistoryRow}){
  const s=OUTCOME[pick.outcome];
  const live=pick.outcome==="pending"&&pick.matchStatus==="live";
  return <li><details className="group overflow-hidden rounded-xl border border-border/70 bg-card/70">
    <summary className="relative flex cursor-pointer list-none items-center gap-3 py-3 pl-4 pr-3 [&::-webkit-details-marker]:hidden">
      <span aria-hidden className={cn("absolute inset-y-0 left-0 w-1",s.bar)}/>
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex flex-wrap items-center gap-1.5">
          <Badge variant={live?"info":s.variant}>{live?"Ao vivo":s.name}</Badge>
          {pick.format&&<span className="text-[10px] font-semibold text-muted-foreground">{pick.format}</span>}
          <span className="text-[10px] text-muted-foreground">{fmtDate(pick.matchScheduledAt??pick.createdAt)}</span>
        </div>
        <BotPickSignal visual={pick.predictedTeamName ? {
          name:pick.predictedTeamName,
          recordedProbability:pick.probability,
          percent:pick.probability!==null && Number.isFinite(pick.probability) &&
            pick.probability>0 && pick.probability<1
            ?Math.round(pick.probability*1000)/10:null,
          kind:"frozen",
          title:"Modelo registrado antes da partida, não uma probabilidade de acerto comprovada.",
        } : null}/>
      </div>
      <div className="shrink-0 text-right">
        <p className={cn("font-mono text-base font-bold tabular-nums",
          pick.profit!==null&&pick.profit>0&&"text-success",pick.profit!==null&&pick.profit<0&&"text-destructive")}>
          {pick.units>0&&pick.outcome!=="pending"?units(pick.profit??0):"—"}
        </p>
        <p className="text-[10px] text-muted-foreground">{pick.odds!==null?"odd "+pick.odds.toFixed(2)+(pick.units>0?"":" · sem stake"):"sem cotação pré-jogo"}</p>
      </div>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90"/>
    </summary>
    <div className="space-y-3 border-t border-border/70 p-4 text-xs leading-5">
      <p className="font-semibold">{pick.matchName}</p>
      <div className="grid gap-x-4 gap-y-1 text-muted-foreground sm:grid-cols-2">
        <p>Registrado: <span className="text-foreground">{fmtDate(pick.createdAt)}</span> (antes do início)</p>
        <p>Resultado: <span className="text-foreground">{pick.score??(pick.outcome==="void"?"anulado (cancelado/alterado)":"aguardando fonte oficial")}</span></p>
        <p>Probabilidade registrada: <span className="text-foreground">{pct(pick.probability)}</span></p>
        <p>Liquidação: <span className="text-foreground">{fmtDate(pick.resolvedAt)}</span></p>
        <p>Modelo: <span className="font-mono text-foreground">{pick.modelVersion}</span></p>
        <p>{oddsNote(pick.odds,pick.oddsSource)}{pick.oddsCapturedAt?" · "+fmtDate(pick.oddsCapturedAt):""}</p>
      </div>
      <div className="rounded-lg border border-primary/15 bg-primary/5 p-3">
        <p className="mb-1 font-semibold">Justificativa congelada</p>
        <p className="text-muted-foreground">{pick.reasoning}</p>
        {pick.evidence.length>0&&<ul className="mt-2 space-y-0.5 text-muted-foreground">
          {pick.evidence.map((r,i)=><li key={i}>• {r}</li>)}</ul>}
      </div>
      <div className="rounded-lg border border-info/20 bg-info/5 p-3 text-muted-foreground">
        <p className="mb-1 flex items-center gap-2 font-semibold text-foreground">
          <EvidenceBars level={pick.evidenceLevel} legend/> Nível de evidência</p>
        {pick.evidenceReasons.map((r,i)=><p key={i}>• {r}</p>)}
      </div>
      {pick.postgameReview&&<div className="rounded-lg border border-warning/20 bg-warning/5 p-3 text-muted-foreground">
        <p className="mb-1 font-semibold text-foreground">Revisão pós-jogo</p>
        <p>{pick.postgameReview.summary}</p>
        {pick.postgameReview.confirmedMaps.map((m,i)=><p key={i}>{m.map}: {m.team1Score}–{m.team2Score}</p>)}
      </div>}
      <p className="text-muted-foreground">Stake: {pick.stakeReason}</p>
      <Link to="/partidas/$matchId" params={{matchId:pick.matchId}}
        className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
        Abrir ficha da partida <ChevronRight className="size-3"/></Link>
    </div>
  </details></li>;
}

/** Honest framing of the odds ledger against the main winrate. */
function OddsLedgerNote({priced,onOpen}:{priced:number;onOpen:()=>void}){
  const fetch=useServerFn(getPregameOpinionHistory);
  const q=useQuery({queryKey:["pregame_opinions_v2","all","all",0,"all","all","",null,null],
    queryFn:()=>fetch({data:{period:"all",status:"all",page:0}}),staleTime:30_000,retry:0});
  const st=q.data?.stats;
  const counted=st?st.won+st.lost:null;
  return <Card className="mb-5 border-info/25 bg-info/5 p-4 text-xs leading-5 text-muted-foreground">
    <p className="font-semibold text-foreground">{priced>0?"Operações com odds auditáveis":"Sem odds históricas"}</p>
    <p>{priced>0?"Os valores de P&L e ROI abaixo vêm só de operações com cotação pré-jogo verificável e stake fixada antes do início.":
      "Nenhuma operação tinha cotação pré-jogo auditável e stake fixada antes do jogo, então não há P&L nem ROI. Nada é estimado."}
      {counted!==null&&<> {counted} resultado(s) ({st!.won}V · {st!.lost}D) e {st!.pending} pendente(s) sem odds continuam no histórico e no winrate da aba <button type="button" className="font-semibold text-primary hover:underline" onClick={onOpen}>Todos os palpites</button>.</>}</p>
    <p className="mt-1">Para os próximos jogos, o preço da Polymarket do lado escolhido (compra, venda, spread e horário) fica gravado junto com o palpite, só como referência; nenhuma vantagem é calculada sem calibração.</p>
  </Card>;
}

function BotWinratePage(){
  const [view,setView]=useState<"opinions"|"ledger"|"postgame">("opinions");
  const [mode,setMode]=useState<BotMode>("ai");
  const [period,setPeriod]=useState<BotPeriod>("all");
  const [format,setFormat]=useState<"all"|"BO1"|"BO3"|"BO5">("all");
  const [status,setStatus]=useState<BotStatusFilter>("all");
  const [page,setPage]=useState(0);
  const [showAbstained,setShowAbstained]=useState(false);
  const fetchDashboard=useServerFn(getBotWinrateDashboard);
  const query=useQuery({
    queryKey:["bot_winrate_v3",mode,period,status,page],
    queryFn:()=>fetchDashboard({data:{mode,period,page,status}}),
    staleTime:30_000,refetchInterval:60_000,refetchIntervalInBackground:false,
    refetchOnWindowFocus:true,retry:0,
  });
  const result=query.data;
  const s=result?.stats[mode];
  const history=result?.history??[];
  const chart=useMemo(()=>realPnlSeries(history),[history]);
  const resolved=(s?.wins??0)+(s?.losses??0);
  const reset=()=>setPage(0);

  return <AppShell>
    <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="label-caps text-primary">Livro-caixa virtual auditável</p>
        <h1 className="font-display text-3xl font-black tracking-tight sm:text-4xl">Bot <span className="text-primary">WinRate</span></h1>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
          <ShieldCheck className="size-3.5 text-success"/> Palpites gravados antes do início, imutáveis, liquidados só com resultado oficial.
        </p>
      </div>
      <Button variant="outline" size="sm" className="gap-1" disabled={query.isFetching} onClick={()=>void query.refetch()}>
        <RefreshCw className={cn("size-3.5",query.isFetching&&"animate-spin")}/> Atualizar
      </Button>
    </header>

    {/* Reality check on top of every tab (designer review 2026-11-09). */}
    <MarketRealityBanner className="mb-4"/>
    <div role="tablist" aria-label="Visão" className="mb-4 grid grid-cols-3 gap-1 rounded-xl border border-border bg-card/60 p-1 sm:inline-grid">
      {([["opinions","Todos os palpites"],["ledger","Apostas com odds"],["postgame","Pós-jogo e saúde"]] as const).map(([id,label])=>
        <button key={id} role="tab" type="button" aria-selected={view===id} onClick={()=>setView(id)}
          className={cn("min-h-11 rounded-lg px-2 py-2 text-xs font-bold transition-colors sm:min-h-0 sm:px-4 sm:text-sm",
            view===id?"bg-primary text-primary-foreground":"text-muted-foreground hover:text-foreground")}>{label}</button>)}
    </div>
    {view==="opinions"&&<div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <div className="inline-flex rounded-lg border border-border bg-card/60 p-0.5" role="tablist" aria-label="Formato">
        {(["all","BO1","BO3","BO5"] as const).map(f=><button key={f} type="button" role="tab" aria-selected={format===f}
          onClick={()=>setFormat(f)}
          className={cn("min-h-11 rounded-md px-3 py-1.5 text-xs font-bold sm:min-h-0",
            format===f?"bg-primary text-primary-foreground shadow-[0_0_14px_-4px_var(--primary)]":"text-muted-foreground hover:text-foreground")}>{f==="all"?"Todos":f}</button>)}
      </div>
      <div className="inline-flex rounded-lg border border-border bg-card/60 p-0.5" aria-label="Período">
        {PERIODS.map(([id,label])=><button key={id} type="button" aria-pressed={period===id}
          onClick={()=>setPeriod(id)}
          className={cn("min-h-11 rounded-md px-2.5 py-1.5 text-xs font-semibold sm:min-h-0",
            period===id?"bg-secondary text-foreground":"text-muted-foreground hover:text-foreground")}>{label}</button>)}
      </div>
    </div>}
    {view==="opinions"&&<BotWinrateSummary period={period} format={format}/>}
    {view==="opinions"&&<PregameOpinionHistory period={period} format={format}/>}
    {view==="postgame"&&<div className="space-y-8"><PostgameReportPanel/><IntegrationHealthPanel/></div>}
    {view==="ledger"&&<>
    <OddsLedgerNote priced={s?.staked??0} onOpen={()=>setView("opinions")}/>
    <div className="mb-5 flex flex-wrap items-center gap-2">
      <div role="tablist" aria-label="Modo do bot" className="inline-flex rounded-lg border border-border bg-card/60 p-0.5">
        {MODES.map(([id,label])=><button key={id} role="tab" aria-selected={mode===id} type="button"
          onClick={()=>{setMode(id);reset();}}
          className={cn("min-h-11 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors sm:min-h-0",
            mode===id?"bg-primary text-primary-foreground":"text-muted-foreground hover:text-foreground")}>
          {label}</button>)}
      </div>
      <div className="ml-auto inline-flex rounded-lg border border-border bg-card/60 p-0.5" aria-label="Período">
        {PERIODS.map(([id,label])=><button key={id} type="button" aria-pressed={period===id}
          onClick={()=>{setPeriod(id);reset();}}
          className={cn("min-h-11 rounded-md px-2.5 py-1.5 text-xs font-semibold sm:min-h-0",
            period===id?"bg-secondary text-foreground":"text-muted-foreground hover:text-foreground")}>{label}</button>)}
      </div>
    </div>

    {query.isError&&<Card className="mb-5 border-destructive/25 p-4 text-sm text-destructive">
      Não foi possível consultar o Bot WinRate agora. Nenhum número é substituído por estimativas.</Card>}
    {!result&&query.isPending&&<div className="mb-5 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      {Array.from({length:8}).map((_,i)=><div key={i} className="h-[84px] animate-pulse rounded-xl border border-border/60 bg-card/50"/>)}
    </div>}
    {result&&!result.ready&&<Card className="mb-5 border-warning/30 bg-warning/5 p-4 text-xs text-muted-foreground">{result.reason}</Card>}

    {result?.ready&&s&&<div className="space-y-6">
      <section aria-label="Indicadores" className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Kpi label="Winrate (resolvidos)" value={pct(s.winrate)} hint={resolved?resolved+" resolvidos, com ou sem odd":"Nenhum pick resolvido ainda"}/>
        <div className="rounded-xl border border-border/70 bg-card/70 p-3.5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Resultado</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums sm:text-2xl">
            <span className="text-success">{s.wins}V</span> <span className="text-muted-foreground">·</span> <span className="text-destructive">{s.losses}D</span>
          </p>
          <p className="mt-0.5 text-[10px] text-muted-foreground">{s.total} picks · {s.pending} pendentes · {s.voids} anulados</p>
        </div>
        <Kpi label="P&L" value={s.staked>0?units(s.units):"Indisponível"} hint={s.staked>0?"Somente stakes com odd pré-jogo":"Sem cotação e stake pré-jogo: nada é calculado"}
          tone={s.units>0?"pos":s.units<0?"neg":undefined}/>
        <Kpi label="ROI" value={s.roi===null?"Indisponível":pct(s.roi)} hint={s.staked>0?units(s.staked).replace("+","")+" arriscadas":"Exige stake e odd válidas"}
          tone={(s.roi??0)>0?"pos":(s.roi??0)<0?"neg":undefined}/>
        <Kpi label="Banca virtual" value={s.staked>0?s.bankroll.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})+"u":"—"} hint={s.staked>0?"Início: 100u":"Sem operações precificadas"}/>
        <Kpi label="Drawdown máx." value={s.staked>0?(s.drawdown>0?"-"+units(s.drawdown).replace("+",""):"0,00u"):"—"} hint="Maior queda a partir de um pico"/>
        <Kpi label="Odd média" value={s.averageOdds===null?"—":s.averageOdds.toFixed(2)} hint="Somente picks liquidados com odd"/>
        <Kpi label="Stake média" value={s.averageStake===null?"—":units(s.averageStake).replace("+","")} hint="Somente stakes > 0u"/>
      </section>

      <FormatBreakdown formats={result.byFormat}/>

      {result.ledger&&<section aria-label="O que está registrado">
        <h2 className="mb-2 text-sm font-bold">O que está registrado</h2>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <LedgerTile icon={Gavel} accent label="Registros com regra de stake" value={String(s.total)} note="Base do P&L deste modo; sem odd pré-jogo a stake é 0u."/>
          <LedgerTile icon={Database} label="Previsões do modelo" value={String(result.ledger.predictions.total)}
            note={result.ledger.predictions.resolved+" resolvidas · "+result.ledger.predictions.pending+" aguardando resultado. Base dos picks, não são apostas."}/>
          <LedgerTile icon={Eye} label="Sinais observacionais" value={String(result.ledger.catalog.selections)} note="Mercados só-Polymarket com equipe escolhida. Sem stake."/>
          <LedgerTile icon={UserCheck} label="Abstenções" value={String(result.ledger.catalog.abstained)} note="Sem evidência suficiente: nenhum lado forçado."/>
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">
          O winrate principal está na aba "Todos os palpites". Aqui ficam só os registros com regra de stake, que são um subconjunto.
        </p>
      </section>}

      <section className="grid gap-4 lg:grid-cols-5">
        <Card className="p-4 lg:col-span-3">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold">Evolução das unidades</h2>
              <p className="text-[11px] text-muted-foreground">Somente P&L real de picks liquidados com stake.</p>
            </div>
            {chart.length>1?(chart.at(-1)!.units>=0?<TrendingUp className="size-5 text-success"/>:<TrendingDown className="size-5 text-destructive"/>):
              <BarChart3 className="size-5 text-muted-foreground"/>}
          </div>
          {chart.length>1?<div className="h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chart} margin={{top:6,right:8,bottom:0,left:0}}>
                <defs><linearGradient id="pnl" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.35}/>
                  <stop offset="100%" stopColor="var(--primary)" stopOpacity={0}/></linearGradient></defs>
                <CartesianGrid stroke="var(--border)" strokeDasharray="3 3"/>
                <XAxis dataKey="n" tick={{fontSize:10,fill:"var(--muted-foreground)"}}/>
                <YAxis width={38} tick={{fontSize:10,fill:"var(--muted-foreground)"}} tickFormatter={v=>v+"u"}/>
                <Tooltip formatter={v=>units(Number(v))} contentStyle={{background:"var(--card)",border:"1px solid var(--border)",fontSize:12}}/>
                <Area type="monotone" dataKey="units" stroke="var(--primary)" strokeWidth={2} fill="url(#pnl)"/>
              </AreaChart>
            </ResponsiveContainer>
          </div>:<div className="flex h-48 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border text-center">
            <BarChart3 className="size-6 text-muted-foreground"/>
            <p className="max-w-xs text-xs text-muted-foreground">
              Ainda não há P&L real: os picks registrados não tinham odd pré-jogo verificável, então ficaram com 0u.
              O gráfico aparece com pelo menos dois picks liquidados com stake.</p>
          </div>}
        </Card>
        <Card className="space-y-2 p-4 text-xs leading-5 text-muted-foreground lg:col-span-2">
          <h2 className="flex items-center gap-2 text-sm font-bold text-foreground"><BrainCircuit className="size-4 text-primary"/> Regras do livro-caixa</h2>
          <p>• Um pick por partida e modo, gravado antes do início e nunca editado.</p>
          <p>• Vitória/derrota só com placar final oficial e coerente com o formato. Placar parcial não liquida.</p>
          <p>• Cancelada ou horário trocado de verdade: anulado (0u). Adiamento sozinho não é derrota.</p>
          <p>• Odd só de cotação pré-jogo verificável; sem ela, stake 0u e ROI indisponível. Odds nunca definem o palpite.</p>
          <p>• O modo Analista é legado: não recebe novos picks, mas seu histórico continua visível.</p>
        </Card>
      </section>

      <section>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold">Registros com regra de stake <span className="font-normal text-muted-foreground">· {result.totalRows}</span></h2>
          <div className="flex flex-wrap gap-1" aria-label="Filtrar por status">
            {STATUS_FILTERS.map(([id,label])=><button key={id} type="button" aria-pressed={status===id}
              onClick={()=>{setStatus(id);reset();}}
              className={cn("rounded-full border px-2.5 py-1 text-[11px] font-semibold",
                status===id?"border-primary/60 bg-primary/15 text-primary":"border-border text-muted-foreground hover:text-foreground")}>{label}</button>)}
          </div>
        </div>
        {history.length===0?<div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border p-8 text-center">
          <Gavel className="size-6 text-muted-foreground"/>
          <p className="text-sm font-semibold">Nenhum pick {status==="all"?"":"com este status "}neste período</p>
          <p className="max-w-sm text-xs text-muted-foreground">Picks só são criados para partidas futuras; nada é reconstruído depois do resultado.</p>
        </div>:<ul className="space-y-2">{history.map(p=><PickRow pick={p} key={p.id}/>)}</ul>}
        {result.totalRows>30&&<div className="mt-3 flex items-center justify-between">
          <span className="text-[11px] text-muted-foreground">Página {page+1}</span>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={page===0||query.isFetching} onClick={()=>setPage(v=>Math.max(0,v-1))}>Anterior</Button>
            <Button size="sm" variant="outline" disabled={(page+1)*30>=result.totalRows||query.isFetching} onClick={()=>setPage(v=>v+1)}>Próxima</Button>
          </div>
        </div>}
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="text-sm font-bold">Sinais observacionais · só Polymarket</h2>
          <p className="text-[11px] text-muted-foreground">Opiniões datadas antes do início para mercados sem partida oficial na base. Não são apostas, não têm stake e não entram no P&L.</p>
        </div>
        <BotResearchHistory key={mode+":"+period} mode={mode} period={period}/>
        <details className="rounded-xl border border-border/70 bg-card/40" onToggle={e=>setShowAbstained((e.target as HTMLDetailsElement).open)}>
          <summary className="cursor-pointer p-3 text-xs font-semibold text-muted-foreground">
            Abstenções {result.ledger?"("+result.ledger.catalog.abstained+")":""} · registros sem lado escolhido
          </summary>
          <div className="border-t border-border/70 p-3">
            {showAbstained&&<BotResearchHistory key={"abs:"+mode+":"+period} mode={mode} period={period} kind="abstained"/>}
          </div>
        </details>
      </section>
    </div>}
    </>}
    <div className="mt-6 space-y-4"><EloProspectivePanel/><ShadowProspectivePanel/><ModelShadowPanel/></div>
    <footer className="mt-8 border-t border-border pt-4 text-[11px] leading-5 text-muted-foreground">
      Winrate = vitórias / (vitórias + derrotas), contando picks sem odd. ROI = P&L / unidades arriscadas, só quando há stakes.
      Valores estritamente virtuais; nenhum modelo garante lucro.
    </footer>
  </AppShell>;
}
