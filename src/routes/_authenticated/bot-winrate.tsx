import {useMemo,useState} from "react";
import {createFileRoute,Link} from "@tanstack/react-router";
import {useQuery} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {Activity,BarChart3,BrainCircuit,CalendarDays,CheckCircle2,
  ChevronRight,Clock3,Crosshair,RefreshCw,ShieldCheck,Target,
  TrendingDown,TrendingUp,Zap} from "lucide-react";
import {Line,LineChart,ResponsiveContainer,CartesianGrid,
  XAxis,YAxis,Tooltip} from "recharts";
import {AppShell,PageHeader} from "@/components/app-shell";
import {Card} from "@/components/ui/card";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {cn} from "@/lib/utils";
import {getBotWinrateDashboard,type BotPeriod,type BotStat,
  type BotHistoryRow} from "@/lib/bot-winrate.functions";
import type {BotMode} from "@/lib/engine/bot-winrate";
import {BotResearchHistory} from "@/components/bot-research-history";

export const Route=createFileRoute("/_authenticated/bot-winrate")({
  head:()=>({
    meta:[{title:"Bot WinRate | CS2 Intelligence"},
      {name:"description",content:"Desempenho auditável do CS2 Intelligence AI: palpites, ROI, unidades virtuais e histórico."}],
  }),
  component:BotWinratePage,
});

const BOTS:Record<BotMode,{title:string;subtitle:string;symbol:typeof Target}> = {
  ai:{title:"CS2 Intelligence AI",subtitle:"Um modelo, histórico auditável",symbol:BrainCircuit},
  ai:{title:"CS2 Intelligence AI",subtitle:"Modelo único validado",symbol:BrainCircuit},
  sniper:{title:"Sniper (legado)",subtitle:"Histórico arquivado",symbol:Crosshair},
  analyst:{title:"Analista Equilibrado",subtitle:"Avaliação ampla",symbol:BrainCircuit},
  underdog:{title:"Caçador de Zebras",subtitle:"Contra a hierarquia do ranking",symbol:Zap},
};
const PERIODS:[BotPeriod,string][]=[
  ["7d","7 dias"],["30d","30 dias"],["90d","90 dias"],["all","Tudo"],
];
const money=(n:number,digits=2)=>Number.isFinite(n)?
  n.toLocaleString("pt-BR",{minimumFractionDigits:digits,maximumFractionDigits:digits})+"u":"—";
const pct=(n:number|null)=>n===null?"—":(n*100).toLocaleString(
  "pt-BR",{minimumFractionDigits:1,maximumFractionDigits:1})+"%";
const fmtDate=(value:string|null)=>{
  if(!value)return "—";
  return new Intl.DateTimeFormat("pt-BR",{
    timeZone:"America/Sao_Paulo",
    day:"2-digit",month:"2-digit",year:"numeric",
    hour:"2-digit",minute:"2-digit",
  }).format(new Date(value));
};
const OUTCOME={
  won:{name:"Acertou",variant:"success" as const},
  lost:{name:"Errou",variant:"danger" as const},
  pending:{name:"Aguardando",variant:"muted" as const},
  void:{name:"Anulado",variant:"warning" as const},
};
function StatTile({label,value,hint,tone}:{label:string;value:string;
  hint:string;tone?:"positive"|"negative"|undefined}){
  return <Card className="space-y-1.5 p-4">
    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
    <p className={cn("font-mono text-2xl font-bold tracking-tight tabular-nums",
      tone==="positive"&&"text-success",tone==="negative"&&"text-destructive")}>
      {value}
    </p>
    <p className="text-[11px] leading-4 text-muted-foreground">{hint}</p>
  </Card>;
}
function BotChoice({id,selected,stat,onChoose}:{
  id:BotMode;selected:boolean;stat:BotStat;onChoose:()=>void;
}){
  const bot=BOTS[id];const Icon=bot.symbol;
  return <button type="button" onClick={onChoose}
    aria-pressed={selected}
    className={cn("rounded-xl border p-4 text-left transition-all",
      selected?"border-primary/60 bg-primary/10 shadow-glow":
        "border-border bg-card/80 hover:border-primary/40 hover:bg-card")}>
    <div className="mb-4 flex items-center justify-between gap-2">
      <div className={cn("flex size-10 items-center justify-center rounded-lg",
        selected?"bg-primary/20 text-primary":"bg-secondary text-foreground")}>
        <Icon className="size-5"/>
      </div>
      <Badge variant={selected?"signal":"muted"}>{selected?"SELECIONADO":"ESTRATÉGIA"}</Badge>
    </div>
    <p className="font-display text-base font-bold">{bot.title}</p>
    <p className="mt-1 text-xs text-muted-foreground">{bot.subtitle}</p>
    <div className="mt-5 flex items-end justify-between gap-2">
      <div>
        <p className="text-[10px] text-muted-foreground">Unidades líquidas</p>
        <p className={cn("font-mono text-xl font-bold tabular-nums",
          stat.units>0?"text-success":stat.units<0?"text-destructive":"text-foreground")}>
          {stat.units>0?"+":""}{money(stat.units)}
        </p>
      </div>
      <div className="text-right">
        <p className="text-[10px] text-muted-foreground">Winrate</p>
        <p className="font-mono text-lg font-bold tabular-nums">{pct(stat.winrate)}</p>
      </div>
    </div>
    <p className="mt-3 text-[11px] text-muted-foreground">
      {stat.wins} acertos · {stat.losses} erros · {stat.pending} pendentes
    </p>
  </button>;
}
function PickHistoryCard({pick}:{pick:BotHistoryRow}){
  const state=OUTCOME[pick.outcome];
  return <details className="group rounded-xl border border-border bg-card/70">
    <summary className="cursor-pointer list-none p-4 [&::-webkit-details-marker]:hidden">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            <Badge variant={state.variant}>{pick.outcome==="pending"&&pick.matchStatus==="live"?"Ao vivo":
              pick.outcome==="pending"&&pick.matchStatus==="upcoming"?"Pré-jogo · aguardando":state.name}</Badge>
            {pick.format&&<Badge variant="muted">{pick.format}</Badge>}
            <span className="text-[11px] text-muted-foreground">{fmtDate(pick.createdAt)}</span>
          </div>
          <p className="text-sm font-bold">{pick.matchName}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Palpite: <span className="font-semibold text-foreground">{pick.predictedTeamName}</span>
            {" · "}Probabilidade registrada: {pct(pick.probability)}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-right">
            <p className={cn("font-mono text-lg font-bold tabular-nums",
              pick.profit!==null&&pick.profit>0&&"text-success",
              pick.profit!==null&&pick.profit<0&&"text-destructive")}>
              {pick.profit===null?"Pendente":(pick.profit>0?"+":"")+money(pick.profit)}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {money(pick.units,1)} · odd {pick.odds?.toFixed(2)??"não registrada"}
            </p>
          </div>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90"/>
        </div>
      </div>
    </summary>
    <div className="space-y-3 border-t border-border/70 px-4 py-4">
      <div className="grid gap-2 text-xs sm:grid-cols-2">
        <div><span className="text-muted-foreground">Registro original: </span>
          {fmtDate(pick.createdAt)} (Brasília)</div>
        <div><span className="text-muted-foreground">Resultado: </span>
          {pick.score??(pick.outcome==="void"?"Cancelada/alterada":"Pendente")}</div>
        <div><span className="text-muted-foreground">Modelo: </span>{pick.modelVersion}</div>
        <div><span className="text-muted-foreground">Liquidação: </span>
          {fmtDate(pick.resolvedAt)}</div>
        <div><span className="text-muted-foreground">Fonte da odd: </span>
          {pick.oddsSource??"Não há cotação verificada"}</div>
        <div><span className="text-muted-foreground">Horário da odd: </span>
          {fmtDate(pick.oddsCapturedAt)}</div>
      </div>
      <div className="rounded-lg border border-primary/15 bg-primary/5 p-3">
        <p className="mb-1 text-xs font-semibold">Justificativa original, congelada</p>
        <p className="text-xs leading-5 text-muted-foreground">{pick.reasoning}</p>
        {pick.evidence.length>0&&<ul className="mt-2 space-y-1 text-xs text-muted-foreground">
          {pick.evidence.map((reason,i)=><li key={i}>• {reason}</li>)}
        </ul>}
      </div>
      {pick.postgameReview&&<div className="space-y-2 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3">
        <p className="text-xs font-semibold">Análise pós-jogo: o que aconteceu?</p>
        <p className="text-xs leading-5 text-muted-foreground">{pick.postgameReview.summary}</p>
        {pick.postgameReview.confirmedMaps.length>0&&<div className="space-y-1 text-[11px] text-muted-foreground">
          <p className="font-semibold text-foreground">Mapas confirmados</p>
          {pick.postgameReview.confirmedMaps.map((m,i)=><p key={i}>
            {m.map}: {m.team1Score}–{m.team2Score}
          </p>)}
        </div>}
        {pick.postgameReview.calendarNotes.length>0&&<details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer font-medium">Agenda e confrontos anteriores</summary>
          <ul className="mt-2 space-y-1">
            {pick.postgameReview.calendarNotes.map((v,i)=><li key={i}>• {v}</li>)}
          </ul>
        </details>}
        <p className="text-[11px] text-muted-foreground">
          Sem prova individual da atuação de jogadores nesta partida, não há atribuição de culpa.
        </p>
      </div>}
      {(pick.outcome==="lost"||pick.outcome==="won")&&!pick.postgameReview&&
        <p className="text-xs text-muted-foreground">
          A revisão factual pós-jogo será anexada na próxima sincronização.
        </p>}
      <p className="text-xs text-muted-foreground">Stake virtual: {pick.stakeReason}</p>
      <Link to="/partidas/$matchId" params={{matchId:pick.matchId}}
        className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
        Abrir ficha da partida <ChevronRight className="size-3"/>
      </Link>
    </div>
  </details>;
}

function BotWinratePage(){
  const mode:BotMode="ai";
  const [period,setPeriod]=useState<BotPeriod>("all");
  const [page,setPage]=useState(0);
  const fetchDashboard=useServerFn(getBotWinrateDashboard);
  const query=useQuery({
    queryKey:["bot_winrate_live",mode,period,page],
    queryFn:()=>fetchDashboard({data:{mode,period,page}}),
    staleTime:30_000,refetchInterval:60_000,refetchIntervalInBackground:false,
    refetchOnWindowFocus:true,retry:0,
  });
  const result=query.data;
  const stats=result?.stats;
  const current=stats?.[mode];
  const history=result?.history??[];
  const chart=useMemo(()=>{
    // A bounded page slice is labelled as such. Never imply that these
    // points represent lifetime returns when only 30 rows were loaded.
    let accumulated=0;
    return history.slice().reverse()
      .filter(x=>x.outcome!=="pending"&&x.profit!==null)
      .map((x,i)=>{
        accumulated+=x.profit??0;
        return {number:i+1,units:Number(accumulated.toFixed(3))};
      });
  },[history]);
  return <AppShell>
    <div className="relative mb-6 overflow-hidden rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/10 via-card to-card p-5 sm:p-8">
      <div className="pointer-events-none absolute -right-16 -top-20 size-64 rounded-full bg-primary/10 blur-3xl"/>
      <div className="relative">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Badge variant="signal"><Activity className="mr-1 size-3"/> CS2 INTELLIGENCE AI V2</Badge>
          <Badge variant="info">100% virtual</Badge>
          <Badge variant="muted">Auditável</Badge>
        </div>
        <h1 className="font-display text-3xl font-black tracking-tight sm:text-4xl">
          Bot <span className="text-primary">WinRate</span>
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">
          Uma única inteligência de CS2, com palpites registrados antes dos jogos.
          Acompanhe acertos, unidades virtuais, calibração e evidências reais.
          O histórico antigo dos filtros foi preservado separadamente no banco.
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
          <ShieldCheck className="size-4 text-success"/>
          Previsões registradas antes do início e imutáveis depois.
          <Button variant="outline" size="sm" className="ml-auto gap-1"
            disabled={query.isFetching} onClick={()=>void query.refetch()}>
            <RefreshCw className={cn("size-3.5",query.isFetching&&"animate-spin")}/>
            Atualizar
          </Button>
        </div>
      </div>
    </div>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="label-caps text-primary">Classificação virtual</p>
        <h2 className="text-lg font-bold">Desempenho do bot único</h2>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {PERIODS.map(([id,label])=><Button size="sm" key={id}
          variant={period===id?"default":"outline"}
          onClick={()=>{setPeriod(id);setPage(0);}}>
          {label}
        </Button>)}
      </div>
    </div>
    <div className="mb-7 rounded-xl border border-primary/30 bg-primary/5 p-4">
      <div className="flex items-center gap-3">
        <BrainCircuit className="size-7 text-primary"/>
        <div>
          <p className="font-semibold">CS2 Intelligence AI</p>
          <p className="text-xs text-muted-foreground">
            O bot publica somente previsões pré-jogo fundamentadas.
            Os três filtros antigos não recebem novas seleções.
          </p>
        </div>
        <Badge variant="success" className="ml-auto">Único bot</Badge>
      </div>
    </div>
    <BotResearchHistory key={mode+":"+period} mode={mode} period={period}/>
        {!result&&query.isPending&&<Card className="mb-5 p-6 text-sm text-muted-foreground">
      Consultando registros auditáveis do CS2 Intelligence AI…
    </Card>}
    {query.isError&&<Card className="mb-5 border-destructive/25 p-5 text-sm text-destructive">
      Não foi possível consultar o Bot WinRate agora. O histórico não será substituído por números fictícios.
    </Card>}
    {result&&!result.ready&&<Card className="mb-6 border-warning/30 bg-warning/5 p-5">
      <div className="flex items-center gap-2 font-semibold">
        <Clock3 className="size-4 text-warning"/> Ativação do histórico pendente
      </div>
      <p className="mt-2 text-xs leading-5 text-muted-foreground">
        {result.reason} O código do bot único está preparado, mas a tabela de resultados precisa estar disponível no banco
        conectado para registrar e conferir palpites reais.
      </p>
    </Card>}

    {result?.ready&&<div className="space-y-6">
      <section>
        <div className="mb-3 flex items-center gap-2">
          <Target className="size-4 text-primary"/>
          <h2 className="text-lg font-bold">Desempenho do {BOTS[mode].title}</h2>
          <Badge variant="muted">{period==="all"?"Histórico total":PERIODS.find(x=>x[0]===period)?.[1]}</Badge>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label="Winrate" value={pct(current?.winrate??null)}
            hint={(current?.wins??0)+" acertos · "+(current?.losses??0)+" erros"}/>
          <StatTile label="Unidades líquidas"
            value={(current?.units??0)>0?"+ "+money(current!.units):money(current?.units??0)}
            hint="P&L apenas de stakes com odds registradas"
            tone={(current?.units??0)>0?"positive":(current?.units??0)<0?"negative":undefined}/>
          <StatTile label="ROI" value={pct(current?.roi??null)}
            hint={(current?.staked??0)>0?money(current!.staked)+" efetivamente arriscadas":"Sem stakes com cotações"}
            tone={(current?.roi??0)>0?"positive":(current?.roi??0)<0?"negative":undefined}/>
          <StatTile label="Banca virtual" value={money(current?.bankroll??100)}
            hint="Saldo inicial: 100 unidades"/>
          <StatTile label="Palpites" value={String(current?.total??0)}
            hint={(current?.pending??0)+" aguardando · "+(current?.voids??0)+" anulados"}/>
          <StatTile label="Máximo drawdown" value={money(current?.drawdown??0)}
            hint="Maior queda de pico, no período"/>
          <StatTile label="Odd média" value={current?.averageOdds===null?"—":
            current?.averageOdds?.toFixed(2)??"—"}
            hint="Somente entradas verificadas e encerradas"/>
          <StatTile label="Stake média" value={current?.averageStake===null?"—":
            money(current?.averageStake??0)}
            hint="Somente stakes virtuais com odds"/>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-5">
        <Card className="space-y-3 p-5 lg:col-span-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-semibold">Evolução das unidades</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Saldo acumulado apenas dos resultados desta página do histórico.
              </p>
            </div>
            {chart.length>1?(chart.at(-1)!.units>=0?
              <TrendingUp className="size-5 text-success"/>:
              <TrendingDown className="size-5 text-destructive"/>):
              <BarChart3 className="size-5 text-muted-foreground"/>}
          </div>
          {chart.length>1?<div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chart} margin={{top:8,right:10,bottom:4,left:4}}>
                <CartesianGrid stroke="var(--border)" strokeDasharray="3 3"/>
                <XAxis dataKey="number" tick={{fontSize:10,fill:"var(--muted-foreground)"}}/>
                <YAxis tick={{fontSize:10,fill:"var(--muted-foreground)"}} width={40}
                  tickFormatter={v=>v+"u"}/>
                <Tooltip formatter={(value)=>money(Number(value))}/>
                <Line type="monotone" dataKey="units" stroke="var(--primary)"
                  strokeWidth={2.5} dot={false}/>
              </LineChart>
            </ResponsiveContainer>
          </div>:<div className="flex h-52 flex-col items-center justify-center gap-2 rounded-lg border border-dashed">
            <BarChart3 className="size-6 text-muted-foreground"/>
            <p className="text-center text-xs text-muted-foreground">
              O gráfico aparece após pelo menos dois palpites liquidados nesta página.
            </p>
          </div>}
        </Card>
        <Card className="space-y-4 p-5 lg:col-span-2">
          <h3 className="font-semibold">Regras da liga</h3>
          <div className="space-y-3 text-xs leading-5 text-muted-foreground">
            <p><CheckCircle2 className="mr-1 inline size-3.5 text-success"/>
              O bot registra somente uma previsão independente antes do início.</p>
            <p><CheckCircle2 className="mr-1 inline size-3.5 text-success"/>
              As escolhas e a versão do modelo ficam congeladas.</p>
            <p><CheckCircle2 className="mr-1 inline size-3.5 text-success"/>
              O resultado só conta após confirmação oficial.</p>
            <p><CheckCircle2 className="mr-1 inline size-3.5 text-success"/>
              Stakes virtuais são limitadas a 2u. Sem odds capturadas, 0u.</p>
          </div>
          {(current?.staked??0)===0&&<div className="rounded-lg border border-warning/25 bg-warning/5 p-3 text-xs leading-5 text-muted-foreground">
            <p className="font-semibold text-warning">Mercados Polymarket em observação</p>
            As odds de CS2 já estão disponíveis para consulta na aba Odds CS2.
            O livro-caixa só registra stakes maiores que 0u depois de
            confirmação dos direitos de uso dos preços, validação do modelo
            e captura de uma cotação anterior ao jogo. Não criamos lucro fictício.
          </div>}
        </Card>
      </section>

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="label-caps text-primary">Registros imutáveis</p>
            <h2 className="text-lg font-bold">Histórico completo do {BOTS[mode].title}</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Clique numa partida para ver justificativa, odds, stake, data e resultado.
            </p>
          </div>
          <Badge variant="muted">{result.totalRows} registros no período</Badge>
        </div>
        {history.length===0?<Card className="p-8 text-center">
          <CalendarDays className="mx-auto mb-3 size-6 text-muted-foreground"/>
          <p className="font-semibold">Nenhum palpite do CS2 Intelligence AI ainda</p>
          <p className="mx-auto mt-2 max-w-md text-xs leading-5 text-muted-foreground">
            O bot só registra seleções futuras que atendem aos seus critérios,
            sem reconstruir apostas depois de conhecer o resultado.
          </p>
        </Card>:<div className="space-y-2">
          {history.map(p=><PickHistoryCard pick={p} key={p.id}/>)}
        </div>}
        <div className="mt-4 flex items-center justify-between gap-3">
          <span className="text-xs text-muted-foreground">
            Página {page+1} · {result.totalRows} registros
          </span>
          <div className="flex gap-2">
            <Button size="sm" variant="outline"
              disabled={page===0||query.isFetching} onClick={()=>setPage(v=>Math.max(0,v-1))}>
              Anterior
            </Button>
            <Button size="sm" variant="outline"
              disabled={(page+1)*30>=result.totalRows||query.isFetching}
              onClick={()=>setPage(v=>v+1)}>Próxima</Button>
          </div>
        </div>
      </section>
    </div>}
    <footer className="mt-8 rounded-xl border border-border p-4 text-xs leading-5 text-muted-foreground">
      Bot WinRate acompanha previsões e operações estritamente virtuais.
      Winrate = acertos / (acertos + erros); ROI = unidades líquidas /
      unidades de stakes liquidadas, quando existem. Palpites sem odd podem
      entrar na taxa de acerto, mas não no retorno financeiro. Comparações
      do novo modelo só ficam comparáveis após amostra suficiente.
      Os filtros antigos permanecem arquivados, sem misturar métricas.
      Nenhum modelo garante lucro real.
    </footer>
  </AppShell>;
}
