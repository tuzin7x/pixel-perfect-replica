import {CheckCircle2,CircleDashed,CircleSlash} from "lucide-react";
import {cn} from "@/lib/utils";
import type {CoverageMatrix,CoverageFactor,TeamProfile} from "@/lib/engine/evidence-coverage";
import {DEFAULT_TZ,formatDate,formatDateTime} from "@/lib/format";
import {FactSource} from "@/components/fact-source";

const ICON={available:CheckCircle2,partial:CircleDashed,missing:CircleSlash};
const TONE={available:"text-success",partial:"text-warning",missing:"text-muted-foreground"};
const wl=(r:{played:number;wins:number})=>r.played?r.wins+"-"+(r.played-r.wins):"—";
/** Date of a fact with no observation of its own: when the dossier checked for it. */
const checkedText=(checkedAt:string|null|undefined,tz:string)=>
  checkedAt?"sem registro · verificado em "+formatDateTime(checkedAt,tz):"sem registro · data da verificação não gravada";
/** Observation date: a bare "AAAA-MM-DD" (Valve edition) stays that civil date; an
 * instant becomes its day in the user's zone (it was shifted to the previous day). */
const factorDate=(f:CoverageFactor,checkedAt:string|null|undefined,tz:string)=>
  f.observedAt?formatDate(f.observedAt,tz):checkedText(checkedAt,tz);

function Profile({name,p,rankingDate,checkedAt,tz}:{name:string;p:TeamProfile;rankingDate:string|null;checkedAt?:string|null;tz:string}){
  return <div data-fact="profile" className="space-y-0.5 rounded-md border border-border/60 px-2.5 py-2 text-[11px] text-muted-foreground">
    <p className="truncate font-medium text-foreground">{name}</p>
    <p>Últimas 5 / 10 / 20: <span className="font-mono text-foreground">{wl(p.last5)} · {wl(p.last10)} · {wl(p.last20)}</span></p>
    <p>Forma ponderada pela data: {p.weightedWinRate===null?"—":Math.round(100*p.weightedWinRate)+"%"}</p>
    <p>Rivais ranqueados: {p.rankedOpponents} · média #{p.avgOpponentRank??"—"}</p>
    <p>Contra top 30: {p.gamesVsTop30?p.winsVsTop30+"/"+p.gamesVsTop30:"sem jogos"}</p>
    <p>BO1 {wl(p.bo1)} · BO3/BO5 {wl(p.bo3plus)}</p>
    <FactSource source={"PandaScore · resultados oficiais"+(rankingDate?"; rivais pelo Valve VRS":"")}
      date={(p.lastPlayedAt?"último jogo "+formatDate(p.lastPlayedAt,tz):checkedText(checkedAt,tz))+
        (rankingDate?" · VRS de "+formatDate(rankingDate,tz):"")}/>
  </div>;
}
/** Motor v2: what evidence exists for this game, what is missing, and why.
 * Every line shows its source and date (`checkedAt` = when the dossier was computed,
 * used for checks that found nothing). */
export function CoveragePanel({m,team1Name,team2Name,tz=DEFAULT_TZ,checkedAt=null,rankingDate=null}:{
  m:CoverageMatrix;team1Name:string;team2Name:string;tz?:string;checkedAt?:string|null;rankingDate?:string|null;
}){
  const pro1=m.arguments.filter(a=>a.side==="team1"),pro2=m.arguments.filter(a=>a.side==="team2");
  const factorOf=(id:string)=>m.factors.find(f=>f.id===id);
  /** Sources/dates of the factors behind a list of arguments (each argument comes from ONE factor). */
  const argSource=(l:typeof pro1)=>{
    const fs=[...new Set(l.map(a=>a.factor))].map(factorOf).filter((f):f is CoverageFactor=>!!f);
    if(!fs.length)return {source:"7x · fatores da cobertura abaixo",date:checkedText(checkedAt,tz)};
    const dates=fs.map(f=>f.observedAt).filter((d):d is string=>!!d).sort();
    return {source:[...new Set(fs.map(f=>f.source))].join(" + "),
      date:dates.length?"dados até "+formatDate(dates.at(-1)!,tz):checkedText(checkedAt,tz)};
  };
  return <div className="space-y-3 rounded-md border border-info/25 bg-info/5 p-3">
    <div className="flex items-center justify-between gap-2">
      <p className="text-xs font-semibold">Cobertura de evidências</p>
      <span className="font-mono text-xs font-bold text-info">{m.coveragePct}%</span>
    </div>
    <div className="grid grid-cols-2 gap-2">
      <Profile name={team1Name} p={m.team1} rankingDate={rankingDate} checkedAt={checkedAt} tz={tz}/>
      <Profile name={team2Name} p={m.team2} rankingDate={rankingDate} checkedAt={checkedAt} tz={tz}/>
    </div>
    {(pro1.length>0||pro2.length>0)&&<div className="grid gap-2 sm:grid-cols-2">
      {[{n:team1Name,l:pro1},{n:team2Name,l:pro2}].map(({n,l})=>{const s=argSource(l);
        return <div key={n} data-fact="arguments" className="rounded-md border border-border/60 px-2.5 py-2">
        <p className="mb-1 truncate text-[11px] font-semibold">A favor de {n}</p>
        <ul className="space-y-1 text-[11px] leading-4 text-muted-foreground">
          {l.length?l.map((a,i)=><li key={i}>• {a.text}</li>):<li>Nenhum fator claro a favor.</li>}
        </ul>
        <FactSource className="mt-1" source={s.source} date={s.date}/></div>;})}
    </div>}
    {m.conflicts.map((c,i)=><p key={i} className="text-[11px] text-warning">{c}</p>)}
    <ul className="grid gap-1 sm:grid-cols-2">{m.factors.map(f=>{const I=ICON[f.status];
      return <li key={f.id} data-fact={"factor:"+f.id} className="flex gap-2 text-[11px] leading-4">
        <I className={cn("mt-0.5 size-3.5 shrink-0",TONE[f.status])} aria-label={f.status}/>
        <div className="min-w-0"><p className="font-medium">{f.label}</p>
          <p className="text-muted-foreground">{f.detail}</p>
          <FactSource source={f.source} date={factorDate(f,checkedAt,tz)}/></div>
      </li>;})}</ul>
  </div>;
}
