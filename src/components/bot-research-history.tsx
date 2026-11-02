import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {CalendarDays,ChevronRight,RefreshCw} from "lucide-react";
import {Card} from "@/components/ui/card";
import {Button} from "@/components/ui/button";
import {Badge} from "@/components/ui/badge";
import {getResearchSignalHistory,type ResearchPeriod} from "@/lib/bot-catalog-history.functions";
import type {BotMode} from "@/lib/engine/bot-winrate";

const fmt=(date:string)=>new Intl.DateTimeFormat("pt-BR",{
  timeZone:"America/Sao_Paulo",day:"2-digit",month:"2-digit",year:"numeric",
  hour:"2-digit",minute:"2-digit",
}).format(new Date(date));
const status={
  won:{label:"Acertou",variant:"success" as const},
  lost:{label:"Errou",variant:"danger" as const},
  pending:{label:"Aguardando resultado",variant:"muted" as const},
  void:{label:"Anulado",variant:"warning" as const},
  abstained:{label:"Sem seleção",variant:"muted" as const},
};
export function BotResearchHistory({mode,period}:{mode:BotMode;period:ResearchPeriod}){
  const [page,setPage]=useState(0);
  const fetch=useServerFn(getResearchSignalHistory);
  const query=useQuery({
    queryKey:["bot_catalog_research_history_v1",mode,period,page],
    queryFn:()=>fetch({data:{mode,period,page}}),
    staleTime:30_000,refetchInterval:60_000,
    refetchIntervalInBackground:false,refetchOnWindowFocus:true,retry:1,
  });
  const result=query.data;
  const stat=result?.stats[mode];
  const accuracy=stat?.accuracy===null||stat?.accuracy===undefined?"—":
    (stat.accuracy*100).toFixed(1)+"%";
  return <section className="mb-7 space-y-3">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <p className="label-caps text-primary">Opiniões registradas antes do início</p>
        <h2 className="text-lg font-bold">Histórico de análises · Polymarket</h2>
        <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">
          Todos os sinais desta seção são registros exploratórios imutáveis.
          Acurácia somente depois de resultado oficial inequívoco; não representam
          apostas, lucro, ROI ou probabilidades calibradas.
        </p>
      </div>
      <Button size="sm" variant="outline" onClick={()=>void query.refetch()}
        disabled={query.isFetching}>
        <RefreshCw className={query.isFetching?"mr-1 size-3.5 animate-spin":"mr-1 size-3.5"}/>
        Atualizar
      </Button>
    </div>
    {query.isError&&<Card className="border-warning/30 p-4 text-xs text-warning">
      Não foi possível consultar os registros de análises no momento.
    </Card>}
    {result&&!result.ready&&<Card className="p-4 text-xs text-muted-foreground">
      {result.reason??"Histórico exploratório aguardando ativação."}
    </Card>}
    {result?.ready&&<>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ["Acurácia verificada",accuracy,(stat?.won??0)+" acertos / "+(stat?.lost??0)+" erros"],
          ["Em acompanhamento",String(stat?.pending??0),"Registrados antes do jogo"],
          ["Seleções",String((stat?.total??0)-(stat?.abstained??0)),"Com escolha de equipe"],
          ["Abstenções",String(stat?.abstained??0),"Sem palpite forçado"],
        ].map(([label,value,note])=><Card key={label} className="space-y-1 p-3">
          <p className="text-[10px] font-semibold uppercase text-muted-foreground">{label}</p>
          <p className="font-mono text-xl font-bold tabular-nums">{value}</p>
          <p className="text-[10px] text-muted-foreground">{note}</p>
        </Card>)}
      </div>
      {!result.history.length?<Card className="p-5 text-center text-xs text-muted-foreground">
        <CalendarDays className="mx-auto mb-2 size-5"/>
        Nenhuma análise registrada para este filtro ainda. O cron só grava
        novas partidas futuras; não cria palpites retroativos.
      </Card>:<div className="space-y-2">
        {result.history.map(row=><details key={row.id}
          className="group rounded-lg border bg-card/70">
          <summary className="cursor-pointer list-none p-3 [&::-webkit-details-marker]:hidden">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={status[row.outcome].variant}>{status[row.outcome].label}</Badge>
                  <span className="text-[10px] text-muted-foreground">
                    Registrado {fmt(row.createdAt)}
                  </span>
                </div>
                <p className="truncate text-xs font-semibold">
                  {row.team1Name} vs {row.team2Name}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {row.predictedTeamName?"Palpite: "+row.predictedTeamName:"Nenhum lado selecionado"}
                  {row.index!==null?" · Índice de forma: "+(row.index*100).toFixed(1)+"%":""}
                </p>
              </div>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90"/>
            </div>
          </summary>
          <div className="space-y-2 border-t p-3 text-xs text-muted-foreground">
            <p><strong className="text-foreground">Motivo original:</strong> {row.reason}</p>
            {row.evidence.map((line,i)=><p key={i}>• {line}</p>)}
            <p>Horário previsto: {fmt(row.scheduledAt)}</p>
            <p>Resultado: {row.resolvedAt?fmt(row.resolvedAt):
              row.outcome==="abstained"?"Abstenção":"Aguardando fonte oficial"}</p>
            {row.matchedResultId&&<p>Resultado confirmado por partida identificada no histórico PandaScore.</p>}
            <p>Sem stake ou odd executável neste registro exploratório.</p>
          </div>
        </details>)}
      </div>}
      {result.truncated&&<p className="text-xs text-warning">
        Há mais de 8.000 registros no período. A acurácia exibida reflete apenas os mais recentes.
      </p>}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-muted-foreground">
          Página {page+1} · {result.totalRows} registros
        </span>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" disabled={page===0||query.isFetching}
            onClick={()=>setPage(v=>Math.max(0,v-1))}>Anterior</Button>
          <Button size="sm" variant="outline"
            disabled={(page+1)*30>=result.totalRows||query.isFetching}
            onClick={()=>setPage(v=>v+1)}>Próxima</Button>
        </div>
      </div>
    </>}
  </section>;
}
