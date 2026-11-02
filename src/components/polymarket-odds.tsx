import {Activity,Clock3,ExternalLink,Radio,ShieldAlert} from "lucide-react";
import {Badge} from "@/components/ui/badge";
import {Card} from "@/components/ui/card";
import {usePolymarketLiveQuotes,type OddsStreamStatus} from "@/lib/polymarket/use-live-odds";
import type {MarketSide,QuoteResult} from "@/lib/polymarket/market-data";

const fmt=(n:number)=>n.toLocaleString("pt-BR",{
  minimumFractionDigits:2,maximumFractionDigits:2,
});
const time=(date:string)=>new Intl.DateTimeFormat("pt-BR",{
  timeZone:"America/Sao_Paulo",
  day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",
}).format(new Date(date));
function OddsSide({label,side}:{label:string;side:MarketSide|null}){
  return <div className="min-w-0 flex-1 rounded-md border bg-background/50 px-3 py-2">
    <p className="truncate text-[11px] font-medium text-muted-foreground" title={label}>{label}</p>
    <p className="mt-1 font-mono text-xl font-bold tabular-nums text-primary">
      {side?fmt(side.decimalOdds):"—"}
    </p>
    <p className="text-[10px] text-muted-foreground">
      {side?Math.round(side.ask*1000)/10+"¢ por contrato":"Sem oferta disponível"}
    </p>
  </div>;
}
/** An informational quote, not a trading button or a sportsbook price. */
export function PolymarketQuoteCard({quote,team1,team2,compact=false,stream}:{
  quote:QuoteResult;team1:string;team2:string;compact?:boolean;stream?:OddsStreamStatus;
}){
  const stale=Date.now()-Date.parse(quote.capturedAt)>120_000;
  return <Card className="overflow-hidden border-primary/15 bg-primary/5">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-primary/10 px-3 py-2">
      <span className="inline-flex items-center gap-1.5 text-[11px] font-bold">
        <Activity className="size-3.5 text-primary"/> Odds Polymarket · Série
      </span>
      {stream&&<span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
        <span className={stream==="connected"?
          "size-1.5 rounded-full bg-success":
          "size-1.5 rounded-full bg-warning"}/>
        {stream==="connected"?"WebSocket conectado":
          stream==="fallback"?"Reconectando • REST de reserva":
          stream==="reconnecting"?"Reconectando…":
          stream==="connecting"?"Conectando ao mercado…":"Sem stream"}
      </span>}
      <Badge variant={!stale&&quote.tradeable?"success":"warning"}>
        {!stale&&quote.tradeable?<Radio className="mr-1 size-3"/>:
          <ShieldAlert className="mr-1 size-3"/>}
        {stale?"Desatualizado":quote.tradeable?"Mercado aberto":"Sem liquidez confirmada"}
      </Badge>
    </div>
    <div className="space-y-2 p-3">
      <div className="flex gap-2">
        <OddsSide label={team1} side={!stale&&quote.tradeable?quote.team1:null}/>
        <OddsSide label={team2} side={!stale&&quote.tradeable?quote.team2:null}/>
      </div>
      {!compact&&<p className="text-[11px] leading-4 text-muted-foreground">
        Cotação bruta estimada a partir da melhor oferta de compra (ASK)
        com profundidade mínima. Não inclui taxas, spread de execução nem
        garante negociação nessa cotação.
      </p>}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <Clock3 className="size-3"/>
          Capturada {time(quote.capturedAt)} (Brasília)
        </span>
        <a href={quote.marketUrl} target="_blank" rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
          onClick={e=>e.stopPropagation()}>
          Fonte original <ExternalLink className="size-3"/>
        </a>
      </div>
    </div>
  </Card>;
}

export function PolymarketMatchOddsView({quote,team1,team2,stream,pending,error}:{
  quote:QuoteResult|undefined;team1:string;team2:string;
  stream:OddsStreamStatus;pending:boolean;error:boolean;
}){
  if(quote)return <PolymarketQuoteCard quote={quote} team1={team1} team2={team2} stream={stream}/>;
  return <Card className="border-border/70 p-3">
    <div className="flex items-center gap-2 text-xs font-semibold">
      <Activity className="size-4 text-primary"/> Odds Polymarket
    </div>
    <p className="mt-1.5 text-[11px] leading-5 text-muted-foreground">
      {pending?"Buscando cotação pública para este confronto…":
        error?"API temporariamente indisponível. Nenhuma cotação será inventada.":
        "Sem mercado de vencedor da série confirmado para esta partida."}
    </p>
    <p className="mt-1 text-[10px] text-muted-foreground">
      WebSocket público em tempo real, com reconexão automática e REST como reserva.
    </p>
  </Card>;
}

export function PolymarketMatchOdds({matchId,team1,team2}:{
  matchId:string;team1:string;team2:string;
}){
  const {query,stream}=usePolymarketLiveQuotes();
  return <PolymarketMatchOddsView quote={query.data?.quotes[matchId]}
    team1={team1} team2={team2} stream={stream}
    pending={query.isPending} error={query.isError}/>;
}
