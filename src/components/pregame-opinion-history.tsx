import {useState} from "react";
import {toast} from "sonner";
import {FormatBreakdown} from "@/components/format-breakdown";
import {runLedgerSettlement} from "@/lib/ledger-admin.functions";
import type {OpinionDashboard} from "@/lib/pregame-opinions.functions";
import {Link} from "@tanstack/react-router";
import {useQuery} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {ChevronRight,Target} from "lucide-react";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Card} from "@/components/ui/card";
import {EvidenceBars} from "@/components/evidence-bars";
import {cn} from "@/lib/utils";
import {getPregameOpinionHistory,type OpinionRow,type OpinionStatus} from "@/lib/pregame-opinions.functions";
import type {BotPeriod} from "@/lib/bot-winrate.functions";

const FILTERS:[OpinionStatus,string][]=[["all","Todos"],["pending","Pendentes"],["won","Vitórias"],["lost","Derrotas"],["void","Anulados"],["abstained","Abstenções"]];
const STATE={
  won:{name:"Vitória",variant:"success" as const,bar:"bg-success"},
  lost:{name:"Derrota",variant:"danger" as const,bar:"bg-destructive"},
  pending:{name:"Pendente",variant:"muted" as const,bar:"bg-muted-foreground/40"},
  void:{name:"Anulado",variant:"warning" as const,bar:"bg-warning/70"},
  abstained:{name:"Sem lado",variant:"muted" as const,bar:"bg-muted-foreground/20"},
};
const KIND:Record<string,string>={recorded_model:"Modelo",exploratory_form:"Forma (exploratório)",preliminary:"Leitura preliminar",neutral:"Sem lado"};
const fmt=(v:string|null)=>v?new Intl.DateTimeFormat("pt-BR",{timeZone:"America/Sao_Paulo",
  day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}).format(new Date(v)):"—";

function Row({r}:{r:OpinionRow}){
  const s=STATE[r.outcome];
  const live=r.outcome==="pending"&&r.matchStatus==="live";
  return <li><details className="group overflow-hidden rounded-xl border border-border/70 bg-card/70">
    <summary className="relative flex cursor-pointer list-none items-center gap-3 py-3 pl-4 pr-3 [&::-webkit-details-marker]:hidden">
      <span aria-hidden className={cn("absolute inset-y-0 left-0 w-1",s.bar)}/>
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex flex-wrap items-center gap-1.5">
          <Badge variant={live?"info":s.variant}>{live?"Ao vivo":s.name}</Badge>
          {r.format&&<span className="text-[10px] font-semibold text-muted-foreground">{r.format}</span>}
          <span className="text-[10px] text-muted-foreground">{fmt(r.scheduledAt)}</span>
          {r.score&&<span className="font-mono text-[10px] text-foreground">{r.score}</span>}
        </div>
        <p className="truncate text-xs text-muted-foreground">{r.team1Name} vs {r.team2Name}</p>
        <div className="mt-0.5 flex flex-wrap items-center gap-2">
          <p className={cn("break-words font-display text-sm font-bold uppercase sm:text-base",
            r.pickedTeamName?"text-pick":"text-muted-foreground")}>{r.pickedTeamName??"Sem palpite"}</p>
          <EvidenceBars level={r.evidenceLevel}/>
        </div>
      </div>
      <div className="shrink-0 text-right">
        <p className="font-mono text-xs font-semibold">{r.referenceOdds?"odd ref. "+r.referenceOdds.toFixed(2):"sem odd"}</p>
        <p className="text-[10px] text-muted-foreground">{KIND[r.kind]??r.kind}</p>
      </div>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90"/>
    </summary>
    <div className="space-y-2 border-t border-border/70 p-4 text-xs leading-5 text-muted-foreground">
      <p>Registrado em <span className="text-foreground">{fmt(r.recordedAt)}</span>, antes do início · liquidação: {fmt(r.settledAt)}</p>
      <p className="text-foreground">{r.summary}</p>
      {r.evidence.map((e,i)=><p key={i}>• {e}</p>)}
      <p>{r.referenceOdds?"Odd de referência "+r.referenceOdds.toFixed(2)+" · "+(r.referenceOddsSource??"")+" · "+fmt(r.referenceOddsCapturedAt)+". Apenas comparação; não definiu o palpite.":
        "Odd não registrada: nenhum mercado verificável no momento do registro."}</p>
      <Link to="/partidas/$matchId" params={{matchId:r.matchId}} className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
        Abrir ficha da partida <ChevronRight className="size-3"/></Link>
    </div>
  </details></li>;
}

const JOB:Record<string,string>={scheduled_live:"Ao vivo",scheduled_full:"Completa",scheduled_history:"Histórico",
  scheduled_history_2026:"Histórico 2026",scheduled_settlement:"Liquidação automática",manual_settlement:"Manual"};
const COUNT_OF:Record<OpinionStatus,(s:OpinionDashboard["stats"])=>number>={
  all:s=>s.total-s.abstained,pending:s=>s.pending,won:s=>s.won,lost:s=>s.lost,void:s=>s.voids,abstained:s=>s.abstained};

function Coverage({d,onSettled}:{d:OpinionDashboard;onSettled:()=>void}){
  const settle=useServerFn(runLedgerSettlement);
  const [busy,setBusy]=useState(false);
  const c=d.coverage;
  return <section aria-label="Cobertura e liquidação" className="grid gap-2 lg:grid-cols-2">
    <div className="rounded-xl border border-border/70 bg-card/60 p-3.5 text-xs leading-5 text-muted-foreground">
      <p className="text-[10px] font-semibold uppercase tracking-wider">Cobertura do registro</p>
      {c?<>
        <p className="mt-1 font-mono text-lg font-bold text-foreground">{c.withPick} / {c.eligible}
          <span className="ml-1 text-xs font-normal text-muted-foreground">partidas encerradas com palpite pré-jogo</span></p>
        <p>Desde {fmt(c.since)} (início do registro). {c.withoutPick>0?c.withoutPick+" encerradas sem palpite gravado: ficam fora do winrate, nada é criado depois.":"Nenhuma encerrada ficou sem palpite."}</p>
      </>:<p className="mt-1">Nenhum palpite registrado ainda.</p>}
      <p className="mt-1">Jogos encerrados antes do início do registro não entram: não havia palpite gravado antes deles.</p>
    </div>
    <div className="rounded-xl border border-border/70 bg-card/60 p-3.5 text-xs leading-5 text-muted-foreground">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider">Conferência de resultados</p>
          <p className="mt-1 text-foreground">Última conferência concluída: <span className="font-semibold">{fmt(d.lastReconciledAt)}</span></p>
          {d.recentFailures>0&&<p className="text-warning">{d.recentFailures} das últimas execuções automáticas falharam ou ficaram incompletas; os palpites esperam a próxima.</p>}
        </div>
        {d.isAdmin&&<Button size="sm" variant="outline" disabled={busy} onClick={async()=>{
          setBusy(true);
          try{
            const r=await settle();
            toast[r.status==="success"?"success":"warning"](r.settled?r.settled+" registro(s) liquidado(s) com resultado oficial.":"Nada novo para liquidar.");
            onSettled();
          }catch(e){toast.error(e instanceof Error?e.message:"Falha na conferência.");}
          finally{setBusy(false);}
        }}>{busy?"Conferindo…":"Conferir resultados agora"}</Button>}
      </div>
      {d.isAdmin&&d.runs.length>0&&<ul className="mt-2 space-y-0.5 border-t border-border/60 pt-2 text-[11px]">
        {d.runs.map((r,i)=><li key={i} className="flex flex-wrap gap-x-2">
          <span className="font-mono">{fmt(r.startedAt)}</span>
          <span>{JOB[r.jobType]??r.jobType}</span>
          <span className={cn(r.status==="success"?"text-success":r.status==="running"?"text-info":"text-warning")}>{r.status}</span>
          {r.settled!==null&&<span>{r.settled} liquidado(s)</span>}
          {r.issues[0]&&<span className="w-full truncate text-muted-foreground" title={r.issues.join(" | ")}>{r.issues[0]}</span>}
        </li>)}
      </ul>}
    </div>
  </section>;
}

/** What is counted where, so no category hides a registered result. */
function Categories({d}:{d:OpinionDashboard}){
  const s=d.stats;
  const items:[string,string,string][]=[
    ["Palpites com vencedor",String(s.total-s.abstained),"Equipe escolhida antes do jogo. Entram no winrate quando o resultado oficial sai."],
    ["Abstenções",String(s.abstained),"Sem nenhum dado que diferencie as equipes. Não entram no winrate."],
    ["Sinais só-Polymarket",d.signals?String(d.signals.selections):"—","Mercados sem partida oficial na base. Ficam separados, na aba Apostas com odds."],
    ["Operações com odds","ver aba","Só palpites com cotação pré-jogo auditável e stake fixada antes. Subconjunto, não substitui este winrate."],
  ];
  return <section aria-label="O que é contado" className="grid grid-cols-2 gap-2 lg:grid-cols-4">
    {items.map(([label,value,note])=><div key={label} className="rounded-xl border border-border/70 bg-card/50 p-3">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="font-mono text-lg font-bold">{value}</p>
      <p className="text-[10px] leading-4 text-muted-foreground">{note}</p>
    </div>)}
  </section>;
}

/** Every pre-game pick the bot showed, recorded automatically before kickoff. */
export function PregameOpinionHistory({period}:{period:BotPeriod}){
  const [status,setStatus]=useState<OpinionStatus>("all");
  const [page,setPage]=useState(0);
  const fetch=useServerFn(getPregameOpinionHistory);
  const q=useQuery({
    queryKey:["pregame_opinions_v1",period,status,page],
    queryFn:()=>fetch({data:{period,status,page}}),
    // Light auto-refresh: new picks and settlements appear without clicking.
    staleTime:15_000,refetchInterval:30_000,refetchIntervalInBackground:false,refetchOnWindowFocus:true,retry:0,
  });
  const d=q.data;const s=d?.stats;
  const pct=s?.winrate==null?"—":(s.winrate*100).toFixed(1).replace(".",",")+"%";
  return <div className="space-y-5">
    {q.isError&&<Card className="border-destructive/25 p-4 text-sm text-destructive">Não foi possível ler os palpites agora.</Card>}
    {s&&<section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4" aria-label="Indicadores dos palpites">
      <div className="rounded-xl border border-border/70 bg-card/70 p-3.5">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Winrate</p>
        <p className="mt-1 font-mono text-2xl font-bold">{pct}</p>
        <p className="text-[10px] text-muted-foreground">{s.won+s.lost} resolvidos</p></div>
      <div className="rounded-xl border border-border/70 bg-card/70 p-3.5">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Resultado</p>
        <p className="mt-1 font-mono text-2xl font-bold"><span className="text-success">{s.won}V</span> · <span className="text-destructive">{s.lost}D</span></p>
        <p className="text-[10px] text-muted-foreground">{s.voids} anulados</p></div>
      <div className="rounded-xl border border-border/70 bg-card/70 p-3.5">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Pendentes</p>
        <p className="mt-1 font-mono text-2xl font-bold">{s.pending}</p>
        <p className="text-[10px] text-muted-foreground">Aguardando resultado oficial</p></div>
      <div className="rounded-xl border border-border/70 bg-card/70 p-3.5">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Com equipe escolhida</p>
        <p className="mt-1 font-mono text-2xl font-bold">{s.total-s.abstained}</p>
        <p className="text-[10px] text-muted-foreground">de {s.total} registros · {s.abstained} abstenção(ões) à parte</p></div>
    </section>}
    {d&&<FormatBreakdown formats={d.byFormat}/>}
    {d&&<Categories d={d}/>}
    {d&&<Coverage d={d} onSettled={()=>void q.refetch()}/>}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-sm font-bold">Todos os palpites do CS2 Intelligence {d&&<span className="font-normal text-muted-foreground">· {d.totalRows}</span>}</h2>
      <div className="flex flex-wrap gap-1">{FILTERS.map(([id,label])=><button key={id} type="button" aria-pressed={status===id}
        onClick={()=>{setStatus(id);setPage(0);}}
        className={cn("rounded-full border px-2.5 py-1 text-[11px] font-semibold",
          status===id?"border-primary/60 bg-primary/15 text-primary":"border-border text-muted-foreground hover:text-foreground")}>
          {label}{s&&<span className="ml-1 font-mono opacity-70">{COUNT_OF[id](s)}</span>}</button>)}</div>
    </div>
    <p className="-mt-3 text-[11px] text-muted-foreground">
      Cada jogo novo recebe o palpite automaticamente nas últimas 24h antes do início, com a análise congelada. Todo palpite com equipe escolhida conta no winrate, com ou sem odd.
    </p>
    {!d&&q.isPending&&<div className="h-40 animate-pulse rounded-xl border border-border/60 bg-card/50"/>}
    {d&&!d.rows.length&&<div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border p-8 text-center">
      <Target className="size-6 text-muted-foreground"/>
      <p className="text-sm font-semibold">Nenhum palpite neste filtro ainda</p>
      <p className="max-w-sm text-xs text-muted-foreground">Os registros começam com os jogos das próximas 24 horas; nada é criado depois do início.</p>
    </div>}
    {d&&d.rows.length>0&&<ul className="space-y-2">{d.rows.map(r=><Row key={r.id} r={r}/>)}</ul>}
    {d&&d.totalRows>30&&<div className="flex justify-end gap-2">
      <Button size="sm" variant="outline" disabled={page===0||q.isFetching} onClick={()=>setPage(v=>Math.max(0,v-1))}>Anterior</Button>
      <Button size="sm" variant="outline" disabled={(page+1)*30>=d.totalRows||q.isFetching} onClick={()=>setPage(v=>v+1)}>Próxima</Button>
    </div>}
  </div>;
}
