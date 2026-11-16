import {Activity,ChevronDown,Clock3,ExternalLink,Radio,ShieldAlert,WifiOff} from "lucide-react";
import {useState,type ReactNode} from "react";
import {Badge} from "@/components/ui/badge";
import {Card} from "@/components/ui/card";
import {Collapsible,CollapsibleContent,CollapsibleTrigger} from "@/components/ui/collapsible";
import {usePolymarketLiveQuotes,type OddsStreamStatus} from "@/lib/polymarket/use-live-odds";
import {normalizedTeam,quoteAgeMs,type MarketSide,type QuoteResult} from "@/lib/polymarket/market-data";
import {PRICE_LABEL,PHASE_LABEL,fixturePhase,formatAge,grossGap,priceState,showsOdds,
  type PriceState} from "@/lib/polymarket/odds-board";
import type {OddsPickRef} from "@/lib/polymarket.functions";
import {useNow} from "@/lib/use-now";
import {DEFAULT_TZ,formatDateTime,formatPct} from "@/lib/format";

const fmt=(n:number)=>n.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2});
const cents=(p:number|null)=>p===null?"—":(Math.round(p*1000)/10).toLocaleString("pt-BR")+"¢";

function OddsSide({label,side,spread,state,picked}:{label:string;side:MarketSide|null;
  spread:number|null;state:PriceState;picked:boolean}){
  const odds=showsOdds(state)&&side;
  return <div className={"min-w-0 flex-1 rounded-md border px-3 py-2 "+
    (picked?"border-success/50 bg-success/10":"bg-background/50")}>
    <p className="truncate text-[11px] font-medium text-muted-foreground" title={label}>
      {label}{picked&&<span className="ml-1 font-bold text-success">· palpite</span>}
    </p>
    <p className="mt-1 font-mono text-xl font-bold tabular-nums text-primary">
      {odds?fmt(side.decimalOdds):"—"}
    </p>
    <p className="font-mono text-[10px] tabular-nums text-muted-foreground">
      {side&&state!=="stale"&&state!=="resolved"?
        "ASK "+cents(side.ask)+" · BID "+cents(side.bid)+(spread!==null?" · spread "+cents(spread):""):
        "Sem oferta utilizável"}
    </p>
  </div>;
}

/** An informational quote, not a trading button or a sportsbook price. */
export function PolymarketQuoteCard({quote,team1,team2,compact=false,stream,feedAt=null,pick,header,tz=DEFAULT_TZ}:{
  quote:QuoteResult;team1:string;team2:string;compact?:boolean;stream?:OddsStreamStatus;
  feedAt?:number|null;pick?:OddsPickRef|null;header?:ReactNode;tz?:string;
}){
  const time=(iso:string)=>formatDateTime(iso,tz);
  const now=useNow(5000);
  const [open,setOpen]=useState(false);
  const t=now??Date.parse(quote.capturedAt);
  const state=priceState(quote,t,feedAt);
  const age=quoteAgeMs(quote,t,feedAt);
  const phase=fixturePhase(quote);
  // Ledger stores official team names; Gamma labels may use aliases.
  const pk=pick?.pickedTeamName?normalizedTeam(pick.pickedTeamName):null;
  const pickedSide=pk?(pk===normalizedTeam(team1)?1:pk===normalizedTeam(team2)?2:null):null;
  const pickedAsk=pickedSide===1?quote.team1?.ask??null:pickedSide===2?quote.team2?.ask??null:null;
  const gap=grossGap(pick?.probability1??null,pickedAsk,state);
  const ok=state==="tradeable";
  return <Card className="overflow-hidden border-primary/15 bg-primary/5">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-primary/10 px-3 py-2">
      {header??<span className="inline-flex items-center gap-1.5 text-[11px] font-bold">
        <Activity className="size-3.5 text-primary"/> Odds Polymarket · Série
      </span>}
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant={phase==="live"?"danger":phase==="verifying"?"warning":"outline"} className="text-[10px]">
          {PHASE_LABEL[phase]}
        </Badge>
        <Badge variant={ok?"success":"warning"} className="text-[10px]">
          {ok?<Radio className="mr-1 size-3"/>:<ShieldAlert className="mr-1 size-3"/>}
          {PRICE_LABEL[state]}
        </Badge>
      </div>
    </div>
    <div className="space-y-2 p-3">
      <div className="flex gap-2">
        <OddsSide label={team1} side={quote.team1} spread={quote.spread1} state={state} picked={pickedSide===1}/>
        <OddsSide label={team2} side={quote.team2} spread={quote.spread2} state={state} picked={pickedSide===2}/>
      </div>
      {pick&&<div className="rounded-md border border-border/60 bg-background/40 px-3 py-2 text-[11px] leading-5">
        <p><span className="font-semibold text-foreground">Palpite registrado:</span>{" "}
          {pick.pickedTeamName??"abstenção (sem vantagem demonstrada)"}
          <span className="text-muted-foreground"> · gravado {time(pick.recordedAt)}</span></p>
        <p className="text-muted-foreground">
          {pick.probability1!==null?"Probabilidade do modelo registrado: "+formatPct(pick.probability1):
            "Sem probabilidade calibrada (leitura "+(pick.kind==="preliminary"?"preliminar":"exploratória")+")"}
          {pick.referenceOdds!==null&&pick.referenceOddsCapturedAt?
            " · odd de referência pré-jogo "+fmt(pick.referenceOdds)+" em "+time(pick.referenceOddsCapturedAt):
            " · nenhuma odd pré-jogo registrada"}
        </p>
        {gap!==null&&<p className="text-muted-foreground">
          Diferença bruta modelo − ASK atual: <span className="font-mono">{(gap*100).toLocaleString("pt-BR",{maximumFractionDigits:1})} p.p.</span>{" "}
          (não é edge líquido: taxas e slippage não verificados)
        </p>}
      </div>}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-muted-foreground">
        <span className="inline-flex items-center gap-1" title={"Observado em "+time(quote.capturedAt)}>
          <Clock3 className="size-3"/>
          Atualizado {formatAge(age)} · {quote.feed==="ws"&&feedAt!==null?"WebSocket":"REST"}
        </span>
        {stream&&stream!=="connected"&&<span className="inline-flex items-center gap-1 text-warning">
          <WifiOff className="size-3"/>
          {stream==="connecting"?"Conectando ao feed…":"Feed ao vivo interrompido"}
        </span>}
        <a href={quote.marketUrl} target="_blank" rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center gap-1 font-semibold text-primary hover:underline sm:min-h-0"
          onClick={e=>e.stopPropagation()}>
          Polymarket <ExternalLink className="size-3"/>
        </a>
      </div>
      {!compact&&<Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger className="inline-flex min-h-11 items-center gap-1 text-[11px] font-semibold text-muted-foreground hover:text-foreground sm:min-h-0">
          <ChevronDown className={"size-3.5 transition-transform "+(open?"rotate-180":"")}/> Detalhes do mercado
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-2 space-y-1 break-all rounded-md bg-background/40 p-2 font-mono text-[10px] leading-4 text-muted-foreground">
          {/* Clean card (owner, 2026-11-16): the method note lives with the other market details. */}
          <p className="font-sans">Odd = 1 ÷ melhor ASK com profundidade mínima, só quando os dois lados têm
            spread ≤ 12¢. Bruta de taxas e slippage; não garante execução.</p>
          <p>Fonte: {quote.source} · feed {quote.feed==="ws"?"WebSocket":"REST /books"}</p>
          <p>Observado: {time(quote.capturedAt)} · última mudança do livro: {quote.bookUpdatedAt?time(quote.bookUpdatedAt):"—"}</p>
          <p>Mercado: {quote.marketTitle}</p>
          <p>market_id {quote.marketId} · evento {quote.eventId}</p>
          <p>token {team1}: {quote.token1}</p>
          <p>token {team2}: {quote.token2}</p>
          <p>Profundidade no ASK: {quote.team1?.askSize??"—"} / {quote.team2?.askSize??"—"} contratos</p>
          <p>Histórico de preços: não armazenado; nenhum gráfico é exibido.</p>
        </CollapsibleContent>
      </Collapsible>}
    </div>
  </Card>;
}

export function PolymarketMatchOddsView({quote,team1,team2,stream,pending,error,feedAt=null}:{
  quote:QuoteResult|undefined;team1:string;team2:string;
  stream:OddsStreamStatus;pending:boolean;error:boolean;feedAt?:number|null;
}){
  if(quote)return <PolymarketQuoteCard quote={quote} team1={team1} team2={team2} stream={stream} feedAt={feedAt}/>;
  return <Card className="border-border/70 p-3">
    <div className="flex items-center gap-2 text-xs font-semibold">
      <Activity className="size-4 text-primary"/> Odds Polymarket
    </div>
    <p className="mt-1.5 text-[11px] leading-5 text-muted-foreground">
      {pending?"Buscando cotação pública para este confronto…":
        error?"API temporariamente indisponível. Nenhuma cotação será inventada.":
        "Sem mercado de vencedor da série confirmado para esta partida."}
    </p>
  </Card>;
}

export function PolymarketMatchOdds({matchId,team1,team2}:{
  matchId:string;team1:string;team2:string;
}){
  const {query,stream,feedAt}=usePolymarketLiveQuotes();
  return <PolymarketMatchOddsView quote={query.data?.quotes[matchId]}
    team1={team1} team2={team2} stream={stream} feedAt={feedAt}
    pending={query.isPending} error={query.isError}/>;
}
