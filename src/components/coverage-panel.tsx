import {CheckCircle2,CircleDashed,CircleSlash} from "lucide-react";
import {cn} from "@/lib/utils";
import type {CoverageMatrix,TeamProfile} from "@/lib/engine/evidence-coverage";

const ICON={available:CheckCircle2,partial:CircleDashed,missing:CircleSlash};
const TONE={available:"text-success",partial:"text-warning",missing:"text-muted-foreground"};
const wl=(r:{played:number;wins:number})=>r.played?r.wins+"-"+(r.played-r.wins):"—";
function Profile({name,p}:{name:string;p:TeamProfile}){
  return <div className="space-y-0.5 rounded-md border border-border/60 px-2.5 py-2 text-[11px] text-muted-foreground">
    <p className="truncate font-medium text-foreground">{name}</p>
    <p>Últimas 5 / 10 / 20: <span className="font-mono text-foreground">{wl(p.last5)} · {wl(p.last10)} · {wl(p.last20)}</span></p>
    <p>Forma ponderada pela data: {p.weightedWinRate===null?"—":Math.round(100*p.weightedWinRate)+"%"}</p>
    <p>Rivais ranqueados: {p.rankedOpponents} · média #{p.avgOpponentRank??"—"}</p>
    <p>Contra top 30: {p.gamesVsTop30?p.winsVsTop30+"/"+p.gamesVsTop30:"sem jogos"}</p>
    <p>BO1 {wl(p.bo1)} · BO3/BO5 {wl(p.bo3plus)}</p>
  </div>;
}
/** Motor v2: what evidence exists for this game, what is missing, and why. */
export function CoveragePanel({m,team1Name,team2Name}:{m:CoverageMatrix;team1Name:string;team2Name:string}){
  const pro1=m.arguments.filter(a=>a.side==="team1"),pro2=m.arguments.filter(a=>a.side==="team2");
  return <div className="space-y-3 rounded-md border border-info/25 bg-info/5 p-3">
    <div className="flex items-center justify-between gap-2">
      <p className="text-xs font-semibold">Cobertura de evidências</p>
      <span className="font-mono text-xs font-bold text-info">{m.coveragePct}%</span>
    </div>
    <div className="grid grid-cols-2 gap-2"><Profile name={team1Name} p={m.team1}/><Profile name={team2Name} p={m.team2}/></div>
    {(pro1.length>0||pro2.length>0)&&<div className="grid gap-2 sm:grid-cols-2">
      {[{n:team1Name,l:pro1},{n:team2Name,l:pro2}].map(({n,l})=><div key={n} className="rounded-md border border-border/60 px-2.5 py-2">
        <p className="mb-1 truncate text-[11px] font-semibold">A favor de {n}</p>
        <ul className="space-y-1 text-[11px] leading-4 text-muted-foreground">
          {l.length?l.map((a,i)=><li key={i}>• {a.text}</li>):<li>Nenhum fator claro a favor.</li>}
        </ul></div>)}
    </div>}
    {m.conflicts.map((c,i)=><p key={i} className="text-[11px] text-warning">{c}</p>)}
    <ul className="grid gap-1 sm:grid-cols-2">{m.factors.map(f=>{const I=ICON[f.status];
      return <li key={f.id} className="flex gap-2 text-[11px] leading-4">
        <I className={cn("mt-0.5 size-3.5 shrink-0",TONE[f.status])} aria-label={f.status}/>
        <div className="min-w-0"><p className="font-medium">{f.label}</p>
          <p className="text-muted-foreground">{f.detail}</p>
          <p className="text-[10px] text-muted-foreground/80">{f.source}{f.observedAt?" · "+new Date(f.observedAt).toLocaleDateString("pt-BR",{timeZone:"America/Sao_Paulo"}):""}</p></div>
      </li>;})}</ul>
  </div>;
}
