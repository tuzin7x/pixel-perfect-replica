import {cn} from "@/lib/utils";
import type {FormatSummary} from "@/lib/engine/ledger-summary";

const pct=(n:number|null)=>n===null?null:(n*100).toLocaleString("pt-BR",{minimumFractionDigits:1,maximumFractionDigits:1})+"%";
const units=(n:number)=>(n>0?"+":"")+n.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})+"u";

/** Winrate per series format. With no resolved pick it says so instead of 0%. */
export function FormatBreakdown({formats,target=.65}:{formats:FormatSummary[];target?:number}){
  if(!formats.length)return null;
  return <section aria-label="Desempenho por formato">
    <h2 className="mb-2 text-sm font-bold">Por formato <span className="font-normal text-muted-foreground">· meta futura {Math.round(target*100)}%</span></h2>
    <div className="grid gap-2 sm:grid-cols-3">
      {formats.map(f=>{
        const rate=pct(f.winrate);
        return <div key={f.format} className="rounded-xl border border-border/70 bg-card/70 p-3.5">
          <div className="flex items-baseline justify-between">
            <p className="font-display text-sm font-bold">{f.format==="unknown"?"Formato não confirmado":f.format}</p>
            <p className="text-[10px] text-muted-foreground">{f.total-f.abstained} palpites</p>
          </div>
          <p className={cn("mt-1 font-mono text-2xl font-bold tabular-nums",
            f.winrate!==null&&f.resolved>=20&&(f.winrate>=target?"text-success":"text-foreground"))}>
            {rate??"—"}</p>
          <p className="text-[11px] text-muted-foreground">
            {f.resolved?<><span className="text-success">{f.won}V</span> · <span className="text-destructive">{f.lost}D</span> · {f.resolved} resolvidos</>:"Nenhum resultado oficial ainda"}
          </p>
          <p className="text-[10px] text-muted-foreground">{f.pending} pendentes · {f.voids} anulados
            {f.priced?" · "+units(f.units??0)+(f.roi!==null?" (ROI "+pct(f.roi)+")":""):" · sem apostas precificadas"}</p>
          {f.resolved>0&&f.resolved<20&&<p className="mt-1 text-[10px] text-warning">Amostra pequena: ainda não indica tendência.</p>}
        </div>;
      })}
    </div>
  </section>;
}
