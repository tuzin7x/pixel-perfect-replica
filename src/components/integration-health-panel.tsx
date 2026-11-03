import {useQuery} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {Activity} from "lucide-react";
import {Card} from "@/components/ui/card";
import {cn} from "@/lib/utils";
import {getIntegrationHealth} from "@/lib/monitoring.functions";
import type {HealthState} from "@/lib/engine/integration-health";

const STATE:Record<HealthState,{label:string;dot:string;text:string}>={
  ok:{label:"Normal",dot:"bg-success",text:"text-success"},
  degraded:{label:"Instável",dot:"bg-warning",text:"text-warning"},
  down:{label:"Parado",dot:"bg-destructive",text:"text-destructive"},
  no_data:{label:"Sem dados",dot:"bg-muted-foreground/50",text:"text-muted-foreground"},
  not_connected:{label:"Não conectado",dot:"bg-muted-foreground/30",text:"text-muted-foreground"},
  waiting:{label:"Aguardando",dot:"bg-muted-foreground/40",text:"text-muted-foreground"},
};
const fmt=(v:string|null)=>v?new Intl.DateTimeFormat("pt-BR",{timeZone:"America/Sao_Paulo",
  day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}).format(new Date(v)):"—";

export function IntegrationHealthPanel(){
  const fetchHealth=useServerFn(getIntegrationHealth);
  const q=useQuery({queryKey:["integration_health"],queryFn:()=>fetchHealth(),
    staleTime:60_000,refetchInterval:120_000,refetchIntervalInBackground:false,retry:0});
  if(q.isError)return <Card className="p-4 text-xs text-destructive">Não foi possível consultar a saúde das fontes agora.</Card>;
  if(!q.data)return <div className="h-40 animate-pulse rounded-xl border border-border/60 bg-card/50"/>;
  const h=q.data,e=h.evidence;
  const overall=STATE[h.overall];
  return <section aria-label="Saúde das integrações" className="space-y-3">
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2 className="flex items-center gap-2 text-sm font-bold"><Activity className="size-4 text-primary"/> Saúde das fontes e rotinas</h2>
        <p className="text-[11px] text-muted-foreground">Reflete a versão em execução no agendador (site publicado). Conferido {fmt(h.checkedAt)}.</p>
      </div>
      <span className={cn("rounded-full border border-border px-2.5 py-1 text-[11px] font-bold",overall.text)}>{overall.label}</span>
    </div>
    <Card className="divide-y divide-border/60 p-0">
      {h.checks.map(c=>{const s=STATE[c.state];return <div key={c.id} className="flex gap-3 p-3">
        <span className={cn("mt-1.5 size-2 shrink-0 rounded-full",s.dot)} aria-hidden/>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <p className="text-xs font-semibold">{c.label}</p>
            <p className={cn("text-[10px] font-bold uppercase tracking-wider",s.text)}>{s.label}</p>
          </div>
          <p className="text-[11px] leading-5 text-muted-foreground">{c.summary}</p>
          {(()=>{const meta=[c.lastSuccessAt?"último ok "+fmt(c.lastSuccessAt):"",
            c.attempts24h>0?c.attempts24h+" tentativas/24h, "+c.failures24h+" falhas":"",
            c.nextCheckAt?"próxima "+fmt(c.nextCheckAt):""].filter(Boolean);
            return meta.length?<p className="font-mono text-[10px] text-muted-foreground/80">{meta.join(" · ")}</p>:null;})()}
          {h.isAdmin&&c.issue&&<p className="mt-0.5 break-words text-[10px] text-warning">{c.issue}</p>}
        </div>
      </div>;})}
    </Card>
    <Card className="p-3">
      <p className="mb-2 text-xs font-semibold">Cobertura de evidências · {e.window} · {e.fixtures} jogos</p>
      <div className="grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
        <Cell label="Escalação datada (2 times)" value={e.lineupBoth+"/"+e.fixtures} note={e.lineupOne+" só um time · "+e.lineupConflicts+" em conflito"}/>
        <Cell label="FACEIT verificado (2 times)" value={e.faceitBoth+"/"+e.fixtures} note={e.verifiedFaceitIds+" IDs verificados no total"}/>
        <Cell label="Mapas e vetos" value={e.mapRows?String(e.mapRows):"Sem fonte"} note="Registros de mapa confirmados"/>
        <Cell label="Elencos observados" value={String(e.teamsWithRoster)} note={e.rosterObservations+" observações datadas"}/>
      </div>
      <p className="mt-2 text-[10px] text-muted-foreground">Só conta escalação observada antes do início; observações posteriores ao jogo não descrevem aquela partida.</p>
    </Card>
  </section>;
}
function Cell({label,value,note}:{label:string;value:string;note:string}){
  return <div className="rounded-lg border border-border/60 bg-background/40 p-2">
    <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
    <p className="font-mono text-base font-bold tabular-nums">{value}</p>
    <p className="text-[10px] text-muted-foreground">{note}</p>
  </div>;
}
