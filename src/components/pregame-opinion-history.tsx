import {useEffect,useState,type ReactNode} from "react";
import {Line,LineChart,ResponsiveContainer,CartesianGrid,XAxis,YAxis,Tooltip,ReferenceLine} from "recharts";
import {Input} from "@/components/ui/input";
import {KIND_LABEL,moneyCell} from "@/lib/opinion-ledger-view";
import {toast} from "sonner";
import {FormatBreakdown} from "@/components/format-breakdown";
import {runLedgerSettlement} from "@/lib/ledger-admin.functions";
import type {OpinionDashboard} from "@/lib/pregame-opinions.functions";
import {Link} from "@tanstack/react-router";
import {useQuery} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {BarChart3,ChevronRight,Search,Target,X} from "lucide-react";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Card} from "@/components/ui/card";
import {EvidenceBars} from "@/components/evidence-bars";
import {BotPickSignal} from "@/components/bot-pick-signal";
import {PickConfidenceBreakdown} from "@/components/pick-confidence-breakdown";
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
const KIND:Record<string,string>=KIND_LABEL;
const fmt=(v:string|null)=>v?new Intl.DateTimeFormat("pt-BR",{timeZone:"America/Sao_Paulo",
  day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}).format(new Date(v)):"—";

function MoneyLabel({r}:{r:OpinionRow}){
  const m=moneyCell({outcome:r.outcome,referenceOdds:r.referenceOdds});
  if(m.kind==="units")return <p className={cn("font-mono text-xs font-bold",m.units>0?"text-success":"text-destructive")}>{(m.units>0?"+":"")+m.units.toFixed(2).replace(".",",")+"u"}</p>;
  if(m.kind==="reference")return <p className="font-mono text-xs font-semibold" title="Odd de referência registrada antes do jogo; sem stake, não gera lucro/prejuízo.">odd ref. {m.odds.toFixed(2).replace(".",",")} · sem stake</p>;
  return <p className="text-[11px] text-muted-foreground" title="Nenhuma cotação pré-jogo verificável foi registrada; lucro/ROI não são calculados.">sem cotação pré-jogo</p>;
}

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
        <BotPickSignal visual={r.pickedTeamName?{
          name:r.pickedTeamName,percent:r.probability,kind:"frozen",
          recordedProbability:r.recordedProbability,
          title:r.probability===null
            ?"Registro pré-jogo sem probabilidade numérica disponível."
            :"Estimativa pré-jogo registrada, não é winrate ou garantia de acerto.",
        }:null}/>
      </div>
      <div className="shrink-0 text-right">
        <MoneyLabel r={r}/>
        <p className="text-[10px] text-muted-foreground">7x Intelligence AI · {KIND[r.kind]??r.kind}</p>
      </div>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90"/>
    </summary>
    <div className="space-y-2 border-t border-border/70 p-4 text-xs leading-5 text-muted-foreground">
      <p className="font-semibold text-foreground">{r.team1Name} vs {r.team2Name}{r.tournament?" · "+r.tournament:""}</p>
      <p>Registrado em <span className="text-foreground">{fmt(r.recordedAt)}</span>, antes do início · liquidação: {fmt(r.settledAt)}
        {" · "}placar oficial: <span className="text-foreground">{r.score??(r.outcome==="void"?"anulado":"ainda não verificado")}</span></p>
      <p className="text-foreground">{r.summary}</p>
      {r.evidence.map((e,i)=><p key={i}>• {e}</p>)}
      <p>{r.referenceOdds?"Odd de referência "+r.referenceOdds.toFixed(2)+" · "+(r.referenceOddsSource??"")+" · "+fmt(r.referenceOddsCapturedAt)+". Apenas comparação; não definiu o palpite.":
        "Sem cotação pré-jogo: nenhum mercado verificável no momento do registro."}
        {" "}Sem stake fixada antes do jogo, então este palpite não tem lucro/prejuízo em unidades.</p>
      <Link to="/partidas/$matchId" params={{matchId:r.matchId}} className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
        Abrir ficha da partida <ChevronRight className="size-3"/></Link>
    </div>
  </details></li>;
}

const JOB:Record<string,string>={scheduled_live:"Ao vivo",scheduled_full:"Completa",scheduled_history:"Histórico",
  scheduled_history_2026:"Histórico 2026",scheduled_history_cs2:"Histórico era CS2",scheduled_settlement:"Liquidação automática",manual_settlement:"Manual"};
const COUNT_OF:Record<OpinionStatus,(s:OpinionDashboard["stats"])=>number>={
  all:s=>s.picks,pending:s=>s.pending,won:s=>s.won,lost:s=>s.lost,void:s=>s.voids,abstained:s=>s.abstained};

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
    ["Palpites com vencedor",String(s.picks),"Equipe escolhida antes do jogo. Entram no winrate quando o resultado oficial sai."],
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

type FormatF="all"|"BO1"|"BO3"|"BO5";type KindF="all"|"recorded_model"|"consensus"|"consensus_elite"|"ml"|"moderate"|"exploratory_form"|"preliminary";
const pctS=(v:number|null)=>v===null?"—":(v*100).toFixed(1).replace(".",",")+"%";

function Chips<T extends string>({label,value,onChange,options}:{label:string;value:T;onChange:(v:T)=>void;options:[T,string,number?][]}){
  return <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1">
    <span className="mr-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{label}</span>
    {options.map(([id,text,n])=><button key={id} type="button" aria-pressed={value===id} onClick={()=>onChange(id)}
      className={cn("rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors",
        value===id?"border-primary/70 bg-primary/15 text-primary":"border-border/70 text-muted-foreground hover:text-foreground")}>
      {text}{n!==undefined&&<span className="ml-1 font-mono opacity-70">{n}</span>}</button>)}
  </div>;
}

function Kpi({label,value,hint,tone}:{label:string;value:ReactNode;hint:ReactNode;tone?:string|undefined}){
  return <div className="rounded-xl border border-border/70 bg-card/70 p-3.5">
    <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
    <p className={cn("mt-1 font-mono text-2xl font-bold tabular-nums",tone)}>{value}</p>
    <p className="text-[10px] leading-4 text-muted-foreground">{hint}</p></div>;
}

/** Cumulative winrate from real resolved picks only; empty state below 2 points. */
function WinrateChart({series}:{series:OpinionDashboard["series"]}){
  return <Card className="p-4">
    <div className="mb-2 flex items-center justify-between gap-2">
      <div><h3 className="text-sm font-bold">Winrate acumulado</h3>
        <p className="text-[11px] text-muted-foreground">Somente palpites resolvidos, na ordem da liquidação. Linha tracejada: meta futura de 65%.</p></div>
      <BarChart3 className="size-5 text-muted-foreground" aria-hidden/>
    </div>
    {series.length>1?<div className="h-44 w-full" role="img" aria-label={"Winrate acumulado após "+series.length+" resultados: "+pctS(series.at(-1)!.winrate)}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={series.map(p=>({...p,pct:Math.round(p.winrate*1000)/10}))} margin={{top:6,right:8,bottom:0,left:0}}>
          <CartesianGrid stroke="var(--border)" strokeDasharray="3 3"/>
          <XAxis dataKey="n" tick={{fontSize:10,fill:"var(--muted-foreground)"}}/>
          <YAxis width={36} domain={[0,100]} tick={{fontSize:10,fill:"var(--muted-foreground)"}} tickFormatter={v=>v+"%"}/>
          <ReferenceLine y={65} stroke="var(--primary)" strokeDasharray="4 4" strokeOpacity={0.6}/>
          <Tooltip formatter={(v)=>[String(v).replace(".",",")+"%","Winrate"]} labelFormatter={(n)=>"Após "+n+" resultado(s)"}
            contentStyle={{background:"var(--card)",border:"1px solid var(--border)",fontSize:12}}/>
          <Line type="monotone" dataKey="pct" stroke="var(--success)" strokeWidth={2} dot={series.length<40}/>
        </LineChart>
      </ResponsiveContainer>
    </div>:<div className="flex h-44 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border text-center">
      <BarChart3 className="size-6 text-muted-foreground"/>
      <p className="max-w-xs text-xs text-muted-foreground">O gráfico aparece com pelo menos 2 palpites resolvidos neste filtro ({series.length} agora).</p>
    </div>}
  </Card>;
}

/** Per-bot breakdown: one bot today, split by the evidence base it used. */
function BotBreakdown({d}:{d:OpinionDashboard}){
  return <Card className="overflow-hidden p-0">
    <div className="border-b border-border/70 p-4">
      <h3 className="text-sm font-bold">7x Intelligence AI · por base de análise</h3>
      <p className="text-[11px] text-muted-foreground">Único bot que registra palpites pré-jogo. Winrate = V / (V + D); pendentes, anulados e abstenções ficam fora do denominador.</p>
    </div>
    <div className="overflow-x-auto">
      <table className="w-full min-w-[30rem] text-xs">
        <thead className="text-[10px] uppercase tracking-wider text-muted-foreground"><tr className="border-b border-border/60">
          <th scope="col" className="px-4 py-2 text-left font-semibold">Base</th>
          <th scope="col" className="px-2 py-2 text-right font-semibold">Palpites</th>
          <th scope="col" className="px-2 py-2 text-right font-semibold">V · D</th>
          <th scope="col" className="px-2 py-2 text-right font-semibold">Winrate</th>
          <th scope="col" className="px-2 py-2 text-right font-semibold">Pend.</th>
          <th scope="col" className="px-4 py-2 text-right font-semibold">Anul.</th></tr></thead>
        <tbody className="font-mono tabular-nums">
          {[...d.byKind,{kind:"total",label:"Total",stats:d.stats}].map(k=><tr key={k.kind} className={cn("border-b border-border/40 last:border-0",k.kind==="total"&&"bg-muted/20 font-bold")}>
            <th scope="row" className="px-4 py-2 text-left font-sans font-semibold">{k.label}</th>
            <td className="px-2 py-2 text-right">{k.stats.picks}</td>
            <td className="px-2 py-2 text-right"><span className="text-success">{k.stats.won}</span> · <span className="text-destructive">{k.stats.lost}</span></td>
            <td className="px-2 py-2 text-right">{pctS(k.stats.winrate)}<span className="ml-1 text-[10px] font-normal text-muted-foreground">n={k.stats.resolved}</span></td>
            <td className="px-2 py-2 text-right">{k.stats.pending}</td>
            <td className="px-4 py-2 text-right">{k.stats.voids}</td></tr>)}
        </tbody>
      </table>
    </div>
  </Card>;
}

/** Every pre-game pick the bot showed, recorded automatically before kickoff. */
export function PregameOpinionHistory({period}:{period:BotPeriod}){
  const [status,setStatus]=useState<OpinionStatus>("all");
  const [format,setFormat]=useState<FormatF>("all");
  const [kind,setKind]=useState<KindF>("all");
  const [search,setSearch]=useState("");const [q,setQ]=useState("");
  const [from,setFrom]=useState("");const [to,setTo]=useState("");
  const [page,setPage]=useState(0);
  // Debounced search: one request after typing pauses, not one per key.
  useEffect(()=>{const t=setTimeout(()=>{setQ(search.trim());setPage(0);},350);return ()=>clearTimeout(t);},[search]);
  const fromIso=from?new Date(from+"T00:00:00").toISOString():null;
  const toIso=to?new Date(to+"T23:59:59.999").toISOString():null;
  const fetch=useServerFn(getPregameOpinionHistory);
  const q2=useQuery({
    queryKey:["pregame_opinions_v2",period,status,page,format,kind,q,fromIso,toIso],
    queryFn:()=>fetch({data:{period,status,page,format,kind,q,from:fromIso,to:toIso}}),
    // Light auto-refresh: new picks and settlements appear without clicking.
    staleTime:15_000,refetchInterval:30_000,refetchIntervalInBackground:false,refetchOnWindowFocus:true,retry:0,
    placeholderData:(prev)=>prev,
  });
  const d=q2.data;const s=d?.stats;
  const active=status!=="all"||format!=="all"||kind!=="all"||Boolean(search||from||to);
  const reset=()=>{setStatus("all");setFormat("all");setKind("all");setSearch("");setQ("");setFrom("");setTo("");setPage(0);};
  const on=<T,>(set:(v:T)=>void)=>(v:T)=>{set(v);setPage(0);};
  return <div className="space-y-5">
    <Card role="search" aria-label="Filtrar palpites" className="space-y-3 border-border/70 bg-surface/95 p-3">
      <div className="grid gap-2 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden/>
          <Input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar equipe ou torneio" aria-label="Buscar equipe ou torneio" className="pl-8"/>
        </div>
        <label className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">De
          <Input type="date" value={from} max={to||undefined} onChange={e=>on(setFrom)(e.target.value)} aria-label="Jogos a partir de"/></label>
        <label className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Até
          <Input type="date" value={to} min={from||undefined} onChange={e=>on(setTo)(e.target.value)} aria-label="Jogos até"/></label>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Chips label="Formato" value={format} onChange={on(setFormat)} options={[["all","Todos"],["BO1","BO1"],["BO3","BO3"],["BO5","BO5"]]}/>
        <Chips label="Base" value={kind} onChange={on(setKind)} options={[["all","Todas"],["consensus","Alta confiança"],["consensus_elite","Elite"],["ml","ML"],["recorded_model","Modelo"],["moderate","Moderado"],["exploratory_form","Forma"],["preliminary","Preliminar"]]}/>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Chips label="Status" value={status} onChange={on(setStatus)} options={FILTERS.map(([id,label])=>[id,label,s?COUNT_OF[id](s):undefined] as [OpinionStatus,string,number?])}/>
        {active&&<button type="button" onClick={reset} className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
          <X className="size-3" aria-hidden/>Limpar filtros</button>}
      </div>
      <p className="text-[11px] text-muted-foreground" aria-live="polite">
        {q2.isFetching?"Atualizando…":d?<><span className="font-semibold text-foreground">{d.totalRows}</span> registro(s) na lista · contadores e gráficos seguem os mesmos filtros</>:"Carregando palpites…"}
      </p>
    </Card>
    {q2.isError&&<Card className="border-destructive/25 p-4 text-sm text-destructive">Não foi possível ler os palpites agora. Nenhum número é substituído por estimativa.
      <Button size="sm" variant="outline" className="ml-2" onClick={()=>void q2.refetch()}>Tentar novamente</Button></Card>}
    {!d&&q2.isPending&&<div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">{Array.from({length:4}).map((_,i)=><div key={i} className="h-[92px] animate-pulse rounded-xl border border-border/60 bg-card/50"/>)}</div>}
    {s&&<section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4" aria-label="Indicadores dos palpites">
      <Kpi label="Winrate" value={pctS(s.winrate)} hint={s.resolved?s.resolved+" resolvidos (V+D)":"Nenhum resultado oficial neste filtro"}/>
      <Kpi label="Resultado" value={<><span className="text-success">{s.won}V</span> · <span className="text-destructive">{s.lost}D</span></>} hint={s.voids+" anulados · fora do winrate"}/>
      <Kpi label="Pendentes" value={s.pending} hint="Aguardando resultado oficial"/>
      <Kpi label="Unidades / ROI" value={s.units===null?"Indisponível":(s.units>0?"+":"")+s.units.toFixed(2).replace(".",",")+"u"}
        tone={s.units===null?"text-muted-foreground text-lg":undefined}
        hint={s.priced?s.priced+" palpites com odd e stake pré-jogo · ROI "+pctS(s.roi):
          "0 de "+s.picks+" palpites têm cotação e stake fixadas antes do jogo"+(s.withReferenceOdds?" ("+s.withReferenceOdds+" só com odd de referência)":"")+". Nada é estimado."}/>
    </section>}
    {d&&<div className="grid gap-4 lg:grid-cols-2"><WinrateChart series={d.series}/><BotBreakdown d={d}/></div>}
    {d&&<PickConfidenceBreakdown bands={d.byConfidence??[]}/>}
    {d&&<FormatBreakdown formats={d.byFormat}/>}
    {d&&<Categories d={d}/>}
    {d&&<Coverage d={d} onSettled={()=>void q2.refetch()}/>}
    <div>
      <h2 className="text-sm font-bold">Todos os palpites do 7x Intelligence {d&&<span className="font-normal text-muted-foreground">· {d.totalRows}</span>}</h2>
      <p className="mt-0.5 text-[11px] text-muted-foreground">
        Cada jogo novo recebe o palpite automaticamente nas últimas 24h antes do início, com a análise congelada. Todo palpite com equipe escolhida conta no winrate, com ou sem odd. Vitórias e derrotas aparecem igualmente.
      </p>
    </div>
    {d&&!d.rows.length&&<div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border p-8 text-center">
      <Target className="size-6 text-muted-foreground"/>
      <p className="text-sm font-semibold">Nenhum palpite neste filtro</p>
      <p className="max-w-sm text-xs text-muted-foreground">{active?"Os filtros só mudam a exibição; nenhum registro foi removido.":"Os registros começam com os jogos das próximas 24 horas; nada é criado depois do início."}</p>
      {active&&<Button size="sm" variant="outline" onClick={reset}>Limpar filtros</Button>}
    </div>}
    {d&&d.rows.length>0&&<ul className={cn("space-y-2",q2.isFetching&&"opacity-70")}>{d.rows.map(r=><Row key={r.id} r={r}/>)}</ul>}
    {d&&d.totalRows>30&&<div className="flex items-center justify-between gap-2">
      <span className="text-[11px] text-muted-foreground">Página {page+1} de {Math.ceil(d.totalRows/30)}</span>
      <div className="flex gap-2">
      <Button size="sm" variant="outline" disabled={page===0||q2.isFetching} onClick={()=>setPage(v=>Math.max(0,v-1))}>Anterior</Button>
      <Button size="sm" variant="outline" disabled={(page+1)*30>=d.totalRows||q2.isFetching} onClick={()=>setPage(v=>v+1)}>Próxima</Button></div>
    </div>}
  </div>;
}
