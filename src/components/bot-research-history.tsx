import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {ChevronRight,Telescope} from "lucide-react";
import {Card} from "@/components/ui/card";
import {BotPickSignal} from "@/components/bot-pick-signal";
import {Button} from "@/components/ui/button";
import {Badge} from "@/components/ui/badge";
import {getResearchSignalHistory,type ResearchPeriod} from "@/lib/bot-catalog-history.functions";
import type {BotMode} from "@/lib/engine/bot-winrate";
import {cn} from "@/lib/utils";

const fmt=(date:string)=>new Intl.DateTimeFormat("pt-BR",{
  timeZone:"America/Sao_Paulo",day:"2-digit",month:"2-digit",
  hour:"2-digit",minute:"2-digit",
}).format(new Date(date));
const status={
  won:{label:"Acertou",variant:"success" as const},
  lost:{label:"Errou",variant:"danger" as const},
  pending:{label:"Aguardando",variant:"muted" as const},
  void:{label:"Anulado",variant:"warning" as const},
  abstained:{label:"Abstenção",variant:"muted" as const},
};

/** Observational, immutable Gamma-only signals. Never bets, odds or ROI.
 * `kind="abstained"` renders the separate, collapsed abstention list. */
export function BotResearchHistory({mode,period,kind="selections"}:{
  mode:BotMode;period:ResearchPeriod;kind?:"selections"|"abstained";
}){
  const [page,setPage]=useState(0);
  const fetch=useServerFn(getResearchSignalHistory);
  const query=useQuery({
    queryKey:["bot_catalog_research_history_v2",mode,period,kind,page],
    queryFn:()=>fetch({data:{mode,period,page,kind}}),
    staleTime:30_000,refetchInterval:60_000,
    refetchIntervalInBackground:false,refetchOnWindowFocus:true,retry:1,
  });
  const result=query.data;
  const stat=result?.stats[mode];
  if(query.isError)return <p className="text-xs text-warning">
    Não foi possível consultar os sinais observacionais agora.</p>;
  if(!result)return <p className="text-xs text-muted-foreground">Carregando sinais…</p>;
  if(!result.ready)return <p className="text-xs text-muted-foreground">
    {result.reason??"Histórico observacional aguardando ativação."}</p>;
  return <div className="space-y-3">
    {kind==="selections"&&stat&&<div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
      <span><strong className="font-mono text-success">{stat.won}</strong> acertos</span>
      <span><strong className="font-mono text-destructive">{stat.lost}</strong> erros</span>
      <span><strong className="font-mono text-foreground">{stat.pending}</strong> aguardando</span>
      <span>Acurácia: <strong className="font-mono text-foreground">{stat.accuracy===null?"—":(stat.accuracy*100).toFixed(1).replace(".", ",")+"%"}</strong></span>
    </div>}
    {!result.history.length?<div className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
      <Telescope className="size-5"/>
      {kind==="abstained"?"Nenhuma abstenção neste período.":
        "Nenhuma opinião observacional com equipe escolhida neste período. Nada é criado retroativamente."}
    </div>:<ul className="space-y-1.5">
      {result.history.map(row=><li key={row.id}><details className="group rounded-lg border border-border/70 bg-card/60">
        <summary className="flex cursor-pointer list-none items-center gap-3 p-3 [&::-webkit-details-marker]:hidden">
          <Badge variant={status[row.outcome].variant} className="shrink-0">{status[row.outcome].label}</Badge>
          <div className="min-w-0 flex-1">
            <BotPickSignal visual={row.predictedTeamName?{
              name:row.predictedTeamName,percent:null,kind:"experimental",
              title:"Sinal observacional: sem jogo oficial e sem probabilidade registrada.",
            }:null} compact/>
            <p className="text-[10px] text-muted-foreground">{fmt(row.scheduledAt)}</p>
          </div>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90"/>
        </summary>
        <div className="space-y-1.5 border-t border-border/70 p-3 text-xs leading-5 text-muted-foreground">
          <p className="font-semibold text-foreground">{row.team1Name} vs {row.team2Name}</p>
          <p><strong className="text-foreground">Motivo original:</strong> {row.reason}</p>
          {row.evidence.map((line,i)=><p key={i}>• {line}</p>)}
          <p>Registrado em {fmt(row.createdAt)} · resultado: {row.resolvedAt?fmt(row.resolvedAt):
            row.outcome==="abstained"?"abstenção (não conta)":"aguardando fonte oficial"}</p>
          <p>Sinal observacional de mercado só-Polymarket: sem odd executável, sem stake, fora do livro-caixa.</p>
        </div>
      </details></li>)}
    </ul>}
    {result.totalRows>30&&<div className="flex items-center justify-between gap-2">
      <span className="text-[11px] text-muted-foreground">Página {page+1} · {result.totalRows} registros</span>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={page===0||query.isFetching}
          onClick={()=>setPage(v=>Math.max(0,v-1))}>Anterior</Button>
        <Button size="sm" variant="outline" className={cn(query.isFetching&&"opacity-70")}
          disabled={(page+1)*30>=result.totalRows||query.isFetching}
          onClick={()=>setPage(v=>v+1)}>Próxima</Button>
      </div>
    </div>}
  </div>;
}
