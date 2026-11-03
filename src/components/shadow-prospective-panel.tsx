import {useQuery} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {Radar} from "lucide-react";
import {Card} from "@/components/ui/card";
import {Badge} from "@/components/ui/badge";
import {getShadowScoreboard} from "@/lib/shadow-forecasts.functions";

const pct=(v:number|null)=>v===null?"—":(v*100).toLocaleString("pt-BR",{minimumFractionDigits:1,maximumFractionDigits:1})+"%";
const num=(v:number|null)=>v===null?"—":v.toLocaleString("pt-BR",{minimumFractionDigits:4,maximumFractionDigits:4});
const VOID:Record<string,string>={cancelled:"cancelada",kickoff_changed:"horário alterado",team_reassigned:"equipe trocada",recorded_after_kickoff:"registrada após o início"};
const SEGS=["ALL","BO1","BO3","BO5"] as const;

/** Prospective (recorded before kickoff) Elo vs V5 scoreboard. Admin-only. */
export function ShadowProspectivePanel(){
  const fetchBoard=useServerFn(getShadowScoreboard);
  const q=useQuery({queryKey:["shadow_scoreboard"],queryFn:()=>fetchBoard(),staleTime:60_000});
  const r=q.data;
  return <Card className="space-y-3 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-sm font-bold"><Radar className="size-4 text-primary"/> Placar prospectivo · Elo vs V5</h2>
      <Badge variant="outline">Prospectivo · registrado antes do jogo</Badge>
    </div>
    <p className="text-[11px] leading-5 text-muted-foreground">
      Cada jogo elegível recebe uma previsão de cada modelo entre 24 h e o início, gravada com a hora do servidor e nunca editada.
      Só conta quando os dois modelos foram gravados e o resultado oficial foi confirmado. Sem odds nem stakes: aqui só se mede acerto e calibração.
    </p>
    {q.isPending&&<div className="h-24 animate-pulse rounded-lg border border-border/60 bg-card/50"/>}
    {q.isError&&<p className="text-xs text-destructive">Não foi possível carregar o placar prospectivo.</p>}
    {r?.access==="restricted"&&<p className="text-xs text-muted-foreground">Visível apenas para administradores.</p>}
    {r?.access==="admin"&&<>
      <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground">
        <span>Situação: <b className="text-foreground">{r.board.status}</b></span>
        <span>· {r.board.segments.ALL.pairs} jogos avaliados</span>
        <span>· {r.board.pending} previsões pendentes</span>
        <span>· {Object.values(r.board.voided).reduce((a,b)=>a+b,0)} anuladas</span>
        {r.board.unpaired>0&&<span>· {r.board.unpaired} sem par (excluídas)</span>}
        {r.board.firstRecordedAt&&<span>· desde {new Date(r.board.firstRecordedAt).toLocaleDateString("pt-BR")}</span>}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-left text-xs">
          <thead className="text-[10px] uppercase tracking-wider text-muted-foreground">
            <tr><th className="py-1.5 pr-2">Formato</th><th className="pr-2">n</th><th className="pr-2">Acerto Elo</th><th className="pr-2">Acerto V5</th>
              <th className="pr-2">Brier Elo / V5</th><th className="pr-2">Log loss Elo / V5</th><th>Veredito</th></tr>
          </thead>
          <tbody className="font-mono tabular-nums">
            {SEGS.map(f=>{const s=r.board.segments[f];
              const ci=(w:{lower:number;upper:number}|null)=>w?` [${pct(w.lower)}–${pct(w.upper)}]`:"";
              return <tr key={f} className="border-t border-border/60">
                <td className="py-1.5 pr-2 font-sans font-semibold">{f==="ALL"?"Todos":f}</td>
                <td className="pr-2">{s.pairs}</td>
                <td className="pr-2">{pct(s.champion.accuracy)}<span className="text-muted-foreground">{ci(s.champion.wilson95)}</span></td>
                <td className="pr-2">{pct(s.challenger.accuracy)}<span className="text-muted-foreground">{ci(s.challenger.wilson95)}</span></td>
                <td className="pr-2">{num(s.champion.brier)} / {num(s.challenger.brier)}</td>
                <td className="pr-2">{num(s.champion.logLoss)} / {num(s.challenger.logLoss)}</td>
                <td className="font-sans text-muted-foreground">{s.verdict}</td>
              </tr>;})}
          </tbody>
        </table>
      </div>
      {Object.keys(r.board.voided).length>0&&<p className="text-[11px] text-muted-foreground">
        Anuladas: {Object.entries(r.board.voided).map(([k,n])=>`${VOID[k]??k} ${n}`).join(" · ")}</p>}
      <p className="text-[11px] leading-5 text-muted-foreground">
        Mínimo de {r.minN} jogos por formato antes de qualquer conclusão. O Elo continua em produção; o V5 só é promovido com
        evidência prospectiva (IC95 da diferença acima de zero). Nenhuma meta de acerto é declarada sem esses dados.
      </p>
    </>}
  </Card>;
}
