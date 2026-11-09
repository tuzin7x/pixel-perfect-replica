import {useQuery} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {ClipboardCheck} from "lucide-react";
import {Card} from "@/components/ui/card";
import {cn} from "@/lib/utils";
import {getPostgameReport} from "@/lib/monitoring.functions";
import type {FormatReport,TargetVerdict} from "@/lib/engine/postgame-report";

const pct=(n:number|null|undefined)=>n===null||n===undefined?"—":
  (n*100).toLocaleString("pt-BR",{minimumFractionDigits:1,maximumFractionDigits:1})+"%";
const num=(n:number|null)=>n===null?"—":n.toLocaleString("pt-BR",{minimumFractionDigits:3,maximumFractionDigits:3});
const VERDICT:Record<TargetVerdict,string>={
  insufficient:"Amostra insuficiente para avaliar a meta de 65%",
  above:"Acima de 65% com 95% de confiança",
  below:"Abaixo de 65% com 95% de confiança",
  inconclusive:"Inconclusivo frente à meta de 65%",
};
const VERDICT_TONE={hit:"text-success",miss:"text-destructive",void:"text-warning",abstained:"text-muted-foreground"};
const VERDICT_NAME={hit:"Acerto",miss:"Erro",void:"Anulado",abstained:"Sem lado"};

function FormatCard({r,title}:{r:FormatReport;title:string}){
  return <div className="rounded-xl border border-border/70 bg-card/60 p-3">
    <div className="flex items-baseline justify-between">
      <p className="text-xs font-bold">{title}</p>
      <p className="font-mono text-lg font-bold tabular-nums">{pct(r.winrate)}</p>
    </div>
    <p className="text-[10px] text-muted-foreground">
      {r.resolved?<>Palpites · IC 95%: {pct(r.ci?.low)}–{pct(r.ci?.high)}</>:"Palpites: sem resultados resolvidos"}
    </p>
    <p className="mt-1 text-[11px]"><span className="text-success">{r.won}V</span> · <span className="text-destructive">{r.lost}D</span>
      <span className="text-muted-foreground"> · {r.voids} anulados · {r.abstained} sem lado · {r.pending} pendentes</span></p>
    <p className="mt-1 text-[10px] text-muted-foreground">{VERDICT[r.verdict]}</p>
    <div className="mt-2 border-t border-border/60 pt-1.5">
      <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">Previsões do modelo · outra base</p>
      <p className="font-mono text-[10px] text-muted-foreground">
        {r.forecasts.n?<>Brier {num(r.forecasts.brier)} · log loss {num(r.forecasts.logLoss)} · n={r.forecasts.n}</>:"Sem previsões com probabilidade resolvidas"}
      </p>
    </div>
  </div>;
}

export function PostgameReportPanel(){
  const fetchReport=useServerFn(getPostgameReport);
  const q=useQuery({queryKey:["postgame_report"],queryFn:()=>fetchReport(),staleTime:60_000,retry:0});
  if(q.isError)return <Card className="p-4 text-xs text-destructive">Não foi possível montar o relatório pós-jogo agora. Nenhum número é estimado.</Card>;
  if(!q.data)return <div className="h-48 animate-pulse rounded-xl border border-border/60 bg-card/50"/>;
  const d=q.data;
  const cal=d.all.forecasts.calibration.filter(b=>b.count>0);
  return <section aria-label="Pós-jogo" className="space-y-4">
    <div>
      <h2 className="flex items-center gap-2 text-sm font-bold"><ClipboardCheck className="size-4 text-primary"/> Avaliação pós-jogo</h2>
      <p className="text-[11px] text-muted-foreground">Vitórias e derrotas de palpites gravados antes do início, com placar oficial. O palpite original nunca é alterado.</p>
    </div>
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      <FormatCard r={d.all} title="Todos"/>
      {d.formats.map(f=><FormatCard key={f.format} r={f} title={f.format}/>)}
    </div>
    <Card className="p-3 text-[11px]">
      <p className="mb-1 text-xs font-semibold">Calibração das previsões com probabilidade</p>
      {cal.length?<div className="grid gap-1">{cal.map(b=><div key={b.from} className="flex flex-wrap justify-between gap-2 font-mono">
        <span>{pct(b.from)}–{pct(b.to)}</span>
        <span>previsto {pct(b.meanPredicted)} · observado {pct(b.observedRate)} (IC {pct(b.ci?.low)}–{pct(b.ci?.high)}) · n={b.count}</span>
      </div>)}</div>:<p className="text-muted-foreground">Nenhuma previsão pré-jogo com probabilidade já resolvida.</p>}
      <p className="mt-2 text-[10px] text-muted-foreground">Brier e log loss medem as previsões com percentual do modelo, não o acerto dos palpites acima; por isso um formato pode ter Brier sem palpites resolvidos. {d.forecastSource} {d.forecastExcluded?d.forecastExcluded+" excluídas por terem sido gravadas após o horário previsto.":""} Palpites de leitura mínima não têm percentual e ficam fora do Brier.</p>
    </Card>
    <div>
      <p className="mb-2 text-xs font-semibold">Revisões recentes</p>
      <p className="mb-2 text-[10px] text-muted-foreground">Só palpites com placar oficial confirmado ou anulados.</p>
      {d.reviews.length===0?<p className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
        Nenhum palpite liquidado ainda.</p>:
      <ul className="space-y-2">{d.reviews.map(r=><li key={r.id} className="rounded-xl border border-border/70 bg-card/50 p-3 text-[11px]">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-xs font-semibold">{r.team1Name} x {r.team2Name} <span className="font-normal text-muted-foreground">· {r.format??"formato ?"}</span></p>
          <span className={cn("text-[10px] font-bold uppercase tracking-wider",VERDICT_TONE[r.review.verdict])}>{VERDICT_NAME[r.review.verdict]}</span>
        </div>
        <p className="mt-1">{r.review.headline}</p>
        {r.review.preGameEvidence.length>0&&<details className="mt-1">
          <summary className="min-h-11 sm:min-h-0 cursor-pointer text-muted-foreground">Evidência gravada antes do jogo</summary>
          <ul className="mt-1 list-disc pl-4 text-muted-foreground">{r.review.preGameEvidence.map((e,i)=><li key={i}>{e}</li>)}</ul>
        </details>}
        <p className="mt-1 text-muted-foreground">{r.review.gaps.join(" ")}</p>
        <p className="mt-1 text-[10px] text-muted-foreground/80">{r.review.caution}</p>
      </li>)}</ul>}
    </div>
    {d.awaitingAbstentions.length>0&&<div>
      <p className="mb-1 text-xs font-semibold">Abstenções aguardando placar oficial</p>
      <p className="mb-2 text-[10px] text-muted-foreground">Nenhum lado foi escolhido e o jogo ainda não terminou oficialmente. Não é revisão nem resultado.</p>
      <ul className="space-y-1">{d.awaitingAbstentions.map(r=><li key={r.id}
        className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg border border-dashed border-border/70 px-3 py-2 text-[11px]">
        <span className="font-semibold">{r.team1Name} x {r.team2Name} <span className="font-normal text-muted-foreground">· {r.format??"formato ?"}</span></span>
        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Sem lado · aguardando</span>
      </li>)}</ul>
    </div>}
  </section>;
}
