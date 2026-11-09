import {FlaskConical} from "lucide-react";
import {Card} from "@/components/ui/card";
import {Badge} from "@/components/ui/badge";
import summary from "@/lib/research/v5-shadow-summary.json";

type M={n:number;logLoss:number|null;brier:number|null;accuracy:number|null};
const pct=(v:number|null)=>v===null?"—":(v*100).toLocaleString("pt-BR",{minimumFractionDigits:1,maximumFractionDigits:1})+"%";
const num=(v:number|null)=>v===null?"—":v.toLocaleString("pt-BR",{minimumFractionDigits:4,maximumFractionDigits:4});
const FORMATS=["ALL","BO1","BO3","BO5"] as const;

/** Read-only view of the frozen V5 shadow study. Never feeds picks or the ledger. */
export function ModelShadowPanel(){
  const reasons=Object.entries(summary.lowConfidenceReasons as Record<string,number>).sort((a,b)=>b[1]-a[1]);
  const testN=(summary.test.ALL.champion as M).n;
  return <Card className="space-y-3 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-sm font-bold"><FlaskConical className="size-4 text-primary"/> Campeão vs challenger V5</h2>
      <Badge variant="outline">Retrospectivo · shadow, não promovido</Badge>
    </div>
    <p className="text-[11px] leading-5 text-muted-foreground">
      Teste retrospectivo, em ordem cronológica, com {testN} séries encerradas desde {new Date(summary.testFrom).toLocaleDateString("pt-BR")}.
      O Elo atual continua registrando previsões, mas só publica recomendações com validação temporal e evidência suficiente por partida.
      O V5 permanece apenas em avaliação, sem odds. Menor log loss = melhor.
    </p>
    <div tabIndex={0} role="region" aria-label="Tabela de modelos em teste" className="overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
      <table className="w-full min-w-[460px] text-left text-xs">
        <thead className="text-[10px] uppercase tracking-wider text-muted-foreground">
          <tr><th className="py-1.5 pr-2">Formato</th><th className="pr-2">n</th><th className="pr-2">Log loss campeão</th><th className="pr-2">Log loss V5</th>
            <th className="pr-2">Acerto campeão</th><th className="pr-2">Acerto V5</th><th>Veredito</th></tr>
        </thead>
        <tbody className="font-mono tabular-nums">
          {FORMATS.map(f=>{const t=summary.test[f];const c=t.champion as M,v=t.v5 as M;
            return <tr key={f} className="border-t border-border/60">
              <td className="py-1.5 pr-2 font-sans font-semibold">{f==="ALL"?"Todos":f}</td>
              <td className="pr-2">{c.n}</td><td className="pr-2">{num(c.logLoss)}</td><td className="pr-2">{num(v.logLoss)}</td>
              <td className="pr-2">{pct(c.accuracy)}</td><td className="pr-2">{pct(v.accuracy)}</td>
              <td className="font-sans text-muted-foreground">{t.delta.verdict}</td>
            </tr>;})}
        </tbody>
      </table>
    </div>
    <p className="text-[11px] leading-5 text-muted-foreground">{summary.decision.reason}</p>
    <details className="rounded-lg border border-border/70 bg-card/40">
      <summary className="min-h-11 sm:min-h-0 cursor-pointer p-2.5 text-[11px] font-semibold text-muted-foreground">Por que a confiança costuma ser baixa</summary>
      <ul className="space-y-1 border-t border-border/70 p-2.5 text-[11px] text-muted-foreground">
        {reasons.map(([r,n])=><li key={r}>• {r} <span className="font-mono">({n} de {testN})</span></li>)}
        <li>• Odd alta (ex.: 4,76) não é oportunidade por si só: só haveria valor se uma probabilidade própria, calibrada e com amostra suficiente, superasse 1/odd.
          Hoje só {summary.oddsInTest} jogos do teste tinham odd pré-jogo, poucos para qualquer conclusão.</li>
      </ul>
    </details>
  </Card>;
}
