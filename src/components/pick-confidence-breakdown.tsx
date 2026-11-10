import {Card} from "@/components/ui/card";
import type {ProbabilityBandStats} from "@/lib/opinion-ledger-view";

export function PickConfidenceBreakdown({bands}:{bands:readonly ProbabilityBandStats[]}){
  return <Card className="overflow-hidden p-0">
    <div className="border-b border-border/70 p-4">
      <h3 className="text-sm font-bold">Winrate por faixa de probabilidade</h3>
      <p className="text-[11px] text-muted-foreground">Probabilidade pré-jogo gravada do lado escolhido, sem arredondar para definir a faixa. Não é nível de evidência nem garantia de acerto.</p>
    </div>
    <div tabIndex={0} role="region" aria-label="Tabela por faixa de confiança" className="overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
      <table className="w-full min-w-[34rem] text-xs" aria-label="Winrate por faixa de probabilidade">
        <thead className="text-[10px] uppercase tracking-wider text-muted-foreground"><tr className="border-b border-border/60">
          <th scope="col" className="px-4 py-2 text-left">Faixa</th>
          <th scope="col" className="px-2 py-2 text-right">Palpites</th>
          <th scope="col" className="px-2 py-2 text-right">V · D</th>
          <th scope="col" className="px-2 py-2 text-right">Winrate</th>
          <th scope="col" className="px-2 py-2 text-right">Pend.</th>
          <th scope="col" className="px-4 py-2 text-right">Anul.</th>
        </tr></thead>
        <tbody className="font-mono tabular-nums">{bands.map(b=><tr key={b.band??"none"} className="border-b border-border/40 last:border-0">
          <th scope="row" className="px-4 py-2 text-left font-sans"><span className="font-semibold">{b.label}</span>
            <span className="block text-[10px] font-normal text-muted-foreground">{b.range}</span></th>
          <td className="px-2 py-2 text-right">{b.stats.picks}</td>
          <td className="px-2 py-2 text-right"><span className="text-success">{b.stats.won}</span> · <span className="text-destructive">{b.stats.lost}</span></td>
          <td className="px-2 py-2 text-right">{b.stats.winrate===null?"—":(b.stats.winrate*100).toLocaleString("pt-BR",{maximumFractionDigits:1})+"%"}
            <span className="ml-1 text-[10px] text-muted-foreground">n={b.stats.resolved}</span></td>
          <td className="px-2 py-2 text-right">{b.stats.pending}</td>
          <td className="px-4 py-2 text-right">{b.stats.voids}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p className="border-t border-border/60 p-3 text-[11px] text-muted-foreground">Winrate = vitórias / (vitórias + derrotas). Pendentes, anulados e abstenções ficam fora do denominador. Os filtros de período, formato e base de análise também valem aqui.</p>
  </Card>;
}
