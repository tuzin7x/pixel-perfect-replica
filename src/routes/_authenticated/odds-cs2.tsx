import {memo,useMemo,useState,type ReactNode} from "react";
import {createFileRoute,Link} from "@tanstack/react-router";
import {useQuery} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {Activity,ArrowRight,BarChart2,Clock3,ExternalLink,Link2Off,RefreshCw,
  Search,ShieldAlert,Trophy,WifiOff} from "lucide-react";
import {AppShell} from "@/components/app-shell";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Card} from "@/components/ui/card";
import {Input} from "@/components/ui/input";
import {PolymarketQuoteCard} from "@/components/polymarket-odds";
import {usePolymarketLiveQuotes,type OddsStreamStatus} from "@/lib/polymarket/use-live-odds";
import type {QuoteResult} from "@/lib/polymarket/market-data";
import {getOddsPageContext,type OddsPickRef} from "@/lib/polymarket.functions";
import {matchesFilter,priceState,sortQuotes,type OddsFilter} from "@/lib/polymarket/odds-board";
import {currentUserQuery} from "@/lib/queries";
import {DEFAULT_TZ,formatDateTime} from "@/lib/format";
import {useNow} from "@/lib/use-now";
import { friendlyErrorMessage } from "@/lib/friendly-error";

export const Route=createFileRoute("/_authenticated/odds-cs2")({
  head:()=>({
    meta:[{title:"Odds CS2 · Polymarket | 7x Intelligence"},
      {name:"description",content:"Preços do livro de ofertas da Polymarket para partidas CS2 vinculadas, com estado, spread, idade do preço e palpite registrado."},
      {property:"og:title",content:"Odds CS2 · Polymarket | 7x Intelligence"},
      {property:"og:description",content:"Cotações CLOB verificadas para partidas CS2, sem odds inventadas."},
      {property:"og:type",content:"website"},{name:"twitter:card",content:"summary"}],
  }),
  component:OddsPage,
});

const FILTERS:Array<[OddsFilter,string]>=[
  ["all","Todos"],["upcoming","Futuros"],["live","Ao vivo"],["verifying","Em verificação"],
  ["tradeable","Com odds"],["finished","Encerrados"],["unlinked","Não vinculados"],
];

function OddsPage(){
  const [term,setTerm]=useState("");
  const [filter,setFilter]=useState<OddsFilter>("all");
  const {query,stream,isStreaming,feedAt,fallbackPollMs}=usePolymarketLiveQuotes();
  const {data:me}=useQuery(currentUserQuery);
  const tz=me?.profile?.timezone??DEFAULT_TZ;
  const now=useNow(5000);
  const quotes=useMemo(()=>Object.values(query.data?.quotes??{}),[query.data]);
  const ids=useMemo(()=>quotes.map(q=>q.matchId).sort(),[quotes]);
  const loadContext=useServerFn(getOddsPageContext);
  const context=useQuery({
    queryKey:["odds_page_context",ids.join(",")],
    queryFn:()=>loadContext({data:{matchIds:ids}}),
    enabled:query.isSuccess,staleTime:60_000,refetchInterval:120_000,retry:1,
  });
  const t=now??0;
  const needle=term.trim().toLocaleLowerCase();
  const hit=(...parts:Array<string|null|undefined>)=>!needle||
    parts.some(p=>p?.toLocaleLowerCase().includes(needle));
  const rows=useMemo(()=>sortQuotes(quotes.filter(q=>
    hit(q.marketTitle,q.team1Label,q.team2Label,q.tournament)&&
    matchesFilter(q,filter,t,feedAt))),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [quotes,filter,needle,t,feedAt]);
  const tradeableNow=quotes.filter(q=>priceState(q,t,feedAt)==="tradeable").length;
  const unlinked=(query.data?.unlinked??[]).filter(g=>hit(g.eventTitle,g.team1,g.team2,g.tournament));
  const finished=(context.data?.finished??[]).filter(f=>hit(f.team1,f.team2,f.tournament));
  const d=query.data?.diagnostics;
  const feedText=isStreaming?"WebSocket CLOB conectado · preços a cada mudança do livro":
    stream==="connecting"?"Conectando ao WebSocket CLOB…":
    stream==="unavailable"?"Sem mercados para assinar · REST a cada "+fallbackPollMs/1000+" s":
    "Feed ao vivo interrompido · reconectando com espera crescente; REST a cada "+fallbackPollMs/1000+" s";

  return <AppShell>
    <section className="mb-5 rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/10 via-card to-card p-5 sm:p-7">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Badge variant="signal"><Activity className="mr-1 size-3"/> POLYMARKET</Badge>
        <Badge variant="info">API pública · somente leitura</Badge>
        <Badge variant={isStreaming?"success":"warning"}>
          {isStreaming?"AO VIVO":stream==="connecting"?"CONECTANDO":"FEED INTERROMPIDO"}
        </Badge>
      </div>
      <h1 className="font-display text-3xl font-black tracking-tight sm:text-4xl">
        Odds <span className="text-primary">CS2</span>
      </h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
        Preços do livro de ofertas da Polymarket para o mercado de vencedor da
        série, só quando o jogo oficial e o mercado batem em equipes, formato e
        horário. Sem preço confiável, nenhuma odd é exibida.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          {isStreaming?<Clock3 className="size-3.5"/>:<WifiOff className="size-3.5 text-warning"/>}
          {feedText}
        </span>
        {query.data&&<span>Consulta: {formatDateTime(query.data.checkedAt,tz)}</span>}
        <Button size="sm" variant="outline" className="ml-auto gap-1"
          disabled={query.isFetching} onClick={()=>void query.refetch()}>
          <RefreshCw className={query.isFetching?"size-3.5 animate-spin":"size-3.5"}/>
          Atualizar agora
        </Button>
      </div>
    </section>

    <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Stat icon={<BarChart2 className="size-4 text-primary"/>} value={query.data?.coverage.matched}
        label="Jogos oficiais vinculados"/>
      <Stat icon={<Activity className="size-4 text-success"/>} value={query.data?tradeableNow:undefined}
        label="Com preço negociável agora"/>
      <Stat icon={<Link2Off className="size-4 text-warning"/>} value={query.data?.unlinked.length}
        label="Mercados sem jogo oficial"/>
      <Stat icon={<ShieldAlert className="size-4 text-muted-foreground"/>} value={query.data?.coverage.requested}
        label="Jogos oficiais avaliados"/>
    </div>

    <div className="mb-4 flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar mercados">
        {FILTERS.map(([id,label])=><Button key={id} size="sm" aria-pressed={filter===id}
          variant={filter===id?"default":"outline"} onClick={()=>setFilter(id)}>{label}</Button>)}
      </div>
      <div className="relative w-full lg:w-64">
        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"/>
        <Input aria-label="Buscar equipe ou campeonato" placeholder="Buscar equipe ou campeonato…"
          className="pl-9" value={term} onChange={e=>setTerm(e.target.value)}/>
      </div>
    </div>

    {query.isPending&&<Card className="p-6 text-sm text-muted-foreground">
      Consultando mercados de CS2 e livros de ofertas públicos…
    </Card>}
    {query.isError&&<Card role="alert" className="border-warning/30 bg-warning/5 p-5">
      <p className="font-semibold text-warning">Polymarket temporariamente indisponível</p>
      <p className="mt-2 text-xs text-muted-foreground">
        {friendlyErrorMessage(query.error)} Nenhuma odd será
        inventada; tente atualizar em instantes.
      </p>
    </Card>}

    {query.isSuccess&&filter==="finished"&&<FinishedList rows={finished} loading={context.isPending}
      error={context.isError} tz={tz}/>}
    {query.isSuccess&&filter==="unlinked"&&<UnlinkedList rows={unlinked} tz={tz}/>}

    {query.isSuccess&&filter!=="finished"&&filter!=="unlinked"&&<>
      {rows.length===0&&<Card className="p-8 text-center">
        <ShieldAlert className="mx-auto mb-3 size-6 text-muted-foreground"/>
        <p className="font-semibold">Nenhum mercado vinculado neste filtro</p>
        <p className="mx-auto mt-2 max-w-xl text-xs leading-5 text-muted-foreground">
          Só aparecem mercados de vencedor da série com as duas equipes, o
          formato e o horário iguais aos do jogo oficial. Mercados sem jogo
          oficial ficam em “Não vinculados”.
        </p>
      </Card>}
      {rows.length>0&&<div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {rows.map(q=><OddsRow key={q.matchId} quote={q} stream={stream} feedAt={feedAt} tz={tz}
          pick={context.data?.picks[q.matchId]??null}
          tournament={context.data?.fixtureInfo[q.matchId]?.tournament??q.tournament??"Torneio"}/>)}
      </div>}
    </>}

    {d&&<Card className="mt-6 p-4 text-xs leading-5 text-muted-foreground">
      <p className="mb-1 font-semibold text-foreground">Diagnóstico desta consulta</p>
      <p>Gamma: {d.gammaEvents} eventos CS2 abertos, {d.seriesMarketsInWindow} com jogo nas
        próximas 96 h e {d.staleOpenEvents} antigos ainda marcados como abertos (ignorados).</p>
      <p>Mercados ignorados por não serem de vencedor da série: {d.ignoredMarketKinds.map} de mapa,
        {" "}{d.ignoredMarketKinds.total} de totais, {d.ignoredMarketKinds.handicap} de handicap,
        {" "}{d.ignoredMarketKinds.other} outros.</p>
      <p>Vínculos: {d.linked} confirmados, {d.ambiguous} ambíguos (recusados), {d.noMarket} jogos oficiais
        sem mercado. Livros: {d.withBooks} com oferta nos dois lados, {d.tradeable} negociáveis,
        {" "}{d.noBook} sem livro.</p>
    </Card>}
    <Card className="mt-3 border-warning/20 p-4 text-xs leading-5 text-muted-foreground">
      <p className="mb-1 font-semibold text-foreground">Sobre estes preços</p>
      Odd decimal = 1 ÷ melhor ASK com profundidade mínima. É bruta de taxas e
      slippage e não é odd de casa de apostas. A resolução financeira do mercado
      não liquida palpites: o Bot WinRate usa só o resultado oficial. Os palpites
      são feitos sem odds; a odd de referência mostrada no palpite é a gravada
      antes do início, nunca a atual.
    </Card>
  </AppShell>;
}

/** Memoized: a WS delta re-renders only the card whose quote changed. */
const OddsRow=memo(function OddsRow({quote:q,stream,feedAt,tz,pick,tournament}:{
  quote:QuoteResult;stream:OddsStreamStatus;feedAt:number|null;tz:string;
  pick:OddsPickRef|null;tournament:string;
}){
  return <div className="min-w-0 space-y-1.5">
    <div className="flex flex-wrap items-center justify-between gap-2 px-1">
      <span className="min-w-0 truncate text-[11px] text-muted-foreground">
        <Clock3 className="mr-1 inline size-3"/>{formatDateTime(q.gameStartTime,tz)}
      </span>
      <Link to="/partidas/$matchId" params={{matchId:q.matchId}}
        className="inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-primary hover:underline sm:min-h-0">
        Analisar partida <ArrowRight className="size-3"/>
      </Link>
    </div>
    <PolymarketQuoteCard quote={q} team1={q.team1Label} team2={q.team2Label}
      stream={stream} feedAt={feedAt} tz={tz} pick={pick}
      header={<span className="min-w-0 truncate text-[11px] font-bold" title={q.marketTitle}>
        <Trophy className="mr-1 inline size-3.5 text-primary"/>
        {tournament}{q.format&&<span className="text-muted-foreground"> · {q.format}</span>}
      </span>}/>
  </div>;
});

function Stat({icon,value,label}:{icon:ReactNode;value:number|undefined;label:string}){
  return <Card className="p-4">
    <div className="mb-2">{icon}</div>
    <p className="font-mono text-2xl font-bold tabular-nums">{value??"—"}</p>
    <p className="text-xs text-muted-foreground">{label}</p>
  </Card>;
}

function FinishedList({rows,loading,error,tz}:{
  rows:import("@/lib/polymarket.functions").OddsFinishedRow[];loading:boolean;error:boolean;tz:string;
}){
  if(loading)return <Card className="p-6 text-sm text-muted-foreground">Carregando resultados oficiais…</Card>;
  if(error)return <Card role="alert" className="p-6 text-sm text-warning">Não foi possível carregar os encerrados.</Card>;
  if(!rows.length)return <Card className="p-8 text-center text-sm text-muted-foreground">
    Nenhum jogo oficial encerrado nas últimas 48 h.
  </Card>;
  return <div className="space-y-2">
    <p className="px-1 text-xs text-muted-foreground">
      Jogos oficiais encerrados nas últimas 48 h. Saem da lista ativa; o histórico fica aqui
      e no Bot WinRate. Sem odd pré-jogo gravada, nenhuma é exibida.
    </p>
    {rows.map(r=>{
      const p=r.pick;
      const result=p?.outcome==="won"?"Acertou":p?.outcome==="lost"?"Errou":p?.outcome==="void"?"Anulado":
        p?.outcome==="abstained"?"Abstenção":p?"Aguardando liquidação":null;
      return <Card key={r.matchId} className="flex flex-col gap-2 p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="truncate text-[11px] text-muted-foreground">
            {r.tournament??"Torneio"}{r.format?" · "+r.format:""} · {formatDateTime(r.scheduledAt,tz)}
          </p>
          <p className="truncate font-semibold">{r.team1} <span className="font-mono text-primary">{r.score??"—"}</span> {r.team2}</p>
          <p className="text-[11px] text-muted-foreground">
            {r.status==="cancelled"?"Cancelado":r.winnerName?"Vencedor oficial: "+r.winnerName:"Resultado oficial pendente"}
          </p>
        </div>
        <div className="shrink-0 text-left text-[11px] sm:text-right">
          {p?<>
            <p>Palpite: <span className="font-semibold">{p.pickedTeamName??"abstenção"}</span></p>
            <p className="text-muted-foreground">
              {p.referenceOdds!==null&&p.referenceOddsCapturedAt?
                "Odd pré-jogo "+p.referenceOdds.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})+" · "+formatDateTime(p.referenceOddsCapturedAt,tz):
                "Sem odd pré-jogo gravada"}
            </p>
            {result&&<Badge variant={p.outcome==="won"?"success":p.outcome==="lost"?"danger":"muted"} className="mt-1 text-[10px]">{result}</Badge>}
          </>:<p className="text-muted-foreground">Sem palpite registrado antes do jogo</p>}
          <Link to="/partidas/$matchId" params={{matchId:r.matchId}}
            className="mt-1 inline-flex items-center gap-1 font-semibold text-primary hover:underline">
            Ver partida <ArrowRight className="size-3"/>
          </Link>
        </div>
      </Card>;
    })}
  </div>;
}

function UnlinkedList({rows,tz}:{rows:import("@/lib/polymarket/market-catalog").PolymarketCatalogGame[];tz:string}){
  if(!rows.length)return <Card className="p-8 text-center text-sm text-muted-foreground">
    Todos os mercados de série das próximas 96 h têm jogo oficial vinculado.
  </Card>;
  return <div className="space-y-2">
    <p className="px-1 text-xs text-muted-foreground">
      Mercados CS2 da Polymarket sem jogo oficial correspondente (equipes, formato
      ou horário não batem, ou o jogo não está na fonte oficial). Não forçamos
      vínculo por nome parecido e não mostramos odd nem palpite aqui.
    </p>
    <div className="grid gap-2 sm:grid-cols-2">
      {rows.map(g=><Card key={g.marketId} className="p-3 text-sm">
        <p className="truncate text-[11px] text-muted-foreground">{g.tournament} · {g.format}</p>
        <p className="truncate font-semibold">{g.team1} vs {g.team2}</p>
        <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span>{g.startedBySchedule?"Horário previsto já passou":formatDateTime(g.gameStartTime,tz)}</span>
          <a href={g.marketUrl} target="_blank" rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
            Polymarket <ExternalLink className="size-3"/>
          </a>
        </div>
        <Badge variant="warning" className="mt-2 text-[10px]">Não vinculado</Badge>
      </Card>)}
    </div>
  </div>;
}
