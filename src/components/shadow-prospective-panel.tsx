import {useQuery} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {Radar} from "lucide-react";
import {Card} from "@/components/ui/card";
import {Badge} from "@/components/ui/badge";
import {getShadowScoreboard} from "@/lib/research/shadow-forecasts.functions";
import {isMarketReference} from "@/lib/engine/market-correction-shadow";

const pct=(v:number|null)=>v===null?"—":(v*100).toLocaleString("pt-BR",{minimumFractionDigits:1,maximumFractionDigits:1})+"%";
const num=(v:number|null)=>v===null?"—":v.toLocaleString("pt-BR",{minimumFractionDigits:4,maximumFractionDigits:4});
const VOID:Record<string,string>={cancelled:"cancelada",kickoff_changed:"horário alterado",team_reassigned:"equipe trocada",recorded_after_kickoff:"registrada após o início"};
const SEGS=["ALL","BO1","BO3","BO5"] as const;

type Board=Extract<Awaited<ReturnType<typeof getShadowScoreboard>>,{access:"admin"}>["board"];
const ci=(w:{lower:number;upper:number}|null)=>w?` [${pct(w.lower)}–${pct(w.upper)}]`:"";

/** Promotion queue status: n >= 150 paired games with the whole IC95 in favour. */
function promotion(board:Board,version?:string):string{
  // The market reference is scored but can never be promoted (it is the market, not a model).
  if(version&&isMarketReference(version))return "referência de mercado: nunca vira palpite";
  const a=board.segments.ALL;
  if(a.pairs<150)return `coletando (${a.pairs}/150)`;
  if(a.deltaLogLoss&&a.deltaLogLoss.lower>0)return "pronto para promoção (decisão do dono)";
  if(a.deltaLogLoss&&a.deltaLogLoss.upper<0)return "reprovado";
  return "inconclusivo, segue coletando";
}

function BoardTable({board,label,version}:{board:Board;label:string;version?:string}){
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground">
      <span className="font-semibold text-foreground">Elo vs {label}</span>
      <span>· Situação: <b className="text-foreground">{board.status}</b></span>
      <span>· {board.segments.ALL.pairs} jogos avaliados</span>
      <span>· {board.pending} previsões pendentes</span>
      <span>· {Object.values(board.voided).reduce((a,b)=>a+b,0)} anuladas</span>
      {board.unpaired>0&&<span>· {board.unpaired} sem par (excluídas)</span>}
      {board.firstRecordedAt&&<span>· desde {new Date(board.firstRecordedAt).toLocaleDateString("pt-BR")}</span>}
      <span>· Fila de promoção: <b className="text-foreground">{promotion(board,version)}</b></span>
    </div>
    <div tabIndex={0} role="region" aria-label="Tabela de modelos em teste" className="overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
      <table className="w-full min-w-[520px] text-left text-xs">
        <thead className="text-[10px] uppercase tracking-wider text-muted-foreground">
          <tr><th className="py-1.5 pr-2">Formato</th><th className="pr-2">n</th><th className="pr-2">Acerto Elo</th><th className="pr-2">Acerto {label}</th>
            <th className="pr-2">Brier Elo / {label}</th><th className="pr-2">Log loss Elo / {label}</th><th>Veredito</th></tr>
        </thead>
        <tbody className="font-mono tabular-nums">
          {SEGS.map(f=>{const s=board.segments[f];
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
    {Object.keys(board.voided).length>0&&<p className="text-[11px] text-muted-foreground">
      Anuladas: {Object.entries(board.voided).map(([k,n])=>`${VOID[k]??k} ${n}`).join(" · ")}</p>}
  </div>;
}

type Market=NonNullable<Extract<Awaited<ReturnType<typeof getShadowScoreboard>>,{access:"admin"}>["market"]>;
const NAME=(v:string)=>v.startsWith("elo-series")?"Elo (produção)":v.startsWith("v7")?"V7":v.startsWith("v6")?"V6":v.startsWith("v5")?"V5":v;
const signed=(v:number|null)=>v===null?"—":(v>0?"+":"")+(v*100).toLocaleString("pt-BR",{minimumFractionDigits:1,maximumFractionDigits:1})+"%";

function MarketTable({market}:{market:Market}){
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground">
      <span className="font-semibold text-foreground">Modelos vs mercado (Polymarket, cotação antes do início)</span>
      <span>· {market.snapshots} cotações registradas</span>
    </div>
    <div tabIndex={0} role="region" aria-label="Tabela de modelos em teste" className="overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
      <table className="w-full min-w-[560px] text-left text-xs">
        <thead className="text-[10px] uppercase tracking-wider text-muted-foreground">
          <tr><th className="py-1.5 pr-2">Modelo</th><th className="pr-2">n</th><th className="pr-2">Acerto modelo / mercado</th>
            <th className="pr-2">Log loss modelo / mercado</th><th className="pr-2">Entradas simuladas</th><th className="pr-2">ROI [IC95]</th><th>Veredito</th></tr>
        </thead>
        <tbody className="font-mono tabular-nums">
          {market.models.map(m=><tr key={m.version} className="border-t border-border/60">
            <td className="py-1.5 pr-2 font-sans font-semibold">{NAME(m.version)}</td>
            <td className="pr-2">{m.n}</td>
            <td className="pr-2">{pct(m.modelAccuracy)} / {pct(m.marketAccuracy)}</td>
            <td className="pr-2">{num(m.modelLogLoss)} / {num(m.marketLogLoss)}</td>
            <td className="pr-2">{m.value.bets}</td>
            <td className="pr-2">{signed(m.value.roi)}{m.value.roi95&&<span className="text-muted-foreground"> [{signed(m.value.roi95.lower)} a {signed(m.value.roi95.upper)}]</span>}</td>
            <td className="font-sans text-muted-foreground">{m.verdict}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
    <p className="text-[11px] leading-5 text-muted-foreground">
      Avaliação histórica: as cotações não entram nas previsões destes modelos. Uma entrada simulada de 1 unidade é contabilizada somente quando a probabilidade
      do modelo supera o preço de referência em pelo menos {Math.round(market.minEdge*100)} pontos, sem taxas. São necessários {market.minN} jogos
      para esta avaliação. Nenhuma operação financeira é executada.
    </p>
  </div>;
}

/** Prospective (recorded before kickoff) Elo vs challengers scoreboard. Admin-only. */
export function ShadowProspectivePanel(){
  const fetchBoard=useServerFn(getShadowScoreboard);
  const q=useQuery({queryKey:["shadow_scoreboard"],queryFn:()=>fetchBoard(),staleTime:60_000});
  const r=q.data;
  const boards=r?.access==="admin"?(r.boards??[{label:"V5",version:r.challenger,board:r.board}]):[];
  return <Card className="space-y-3 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-sm font-bold"><Radar className="size-4 text-primary"/> Placar prospectivo · Elo vs V5, V6 e V7</h2>
      <Badge variant="outline">Prospectivo · registrado antes do jogo</Badge>
    </div>
    <p className="text-[11px] leading-5 text-muted-foreground">
      Cada jogo elegível recebe uma previsão de cada modelo antes do início (Elo, V5 e V7 a partir de 24 h; V6 a partir de 6 h, para usar resultados
      do mesmo evento), gravada com a hora do servidor e nunca editada. Só conta quando o Elo e o desafiante foram gravados e o resultado oficial
      foi confirmado. Sem odds nem stakes: aqui só se mede acerto e calibração.
    </p>
    <p className="text-[11px] leading-5 text-muted-foreground">
      O V7 avalia trocas de pelo menos dois jogadores entre edições Valve. Na falta de comparação Valve utilizável, usa elencos declarados
      pela PandaScore que já haviam sido observados nas datas das edições. Não são escalações confirmadas. O V7 permanece em pesquisa.
    </p>
    {q.isPending&&<div className="h-24 animate-pulse rounded-lg border border-border/60 bg-card/50"/>}
    {q.isError&&<p className="text-xs text-destructive">Não foi possível carregar o placar prospectivo.</p>}
    {r?.access==="restricted"&&<p className="text-xs text-muted-foreground">Visível apenas para administradores.</p>}
    {r?.access==="admin"&&<>
      {boards.map(b=><BoardTable key={b.version} board={b.board} label={b.label} version={b.version}/>)}
      {r.market?<MarketTable market={r.market}/>:<p className="text-[11px] text-muted-foreground">
        Comparação com o mercado indisponível: a tabela de cotações ainda não existe neste banco (migração 0021 pendente).</p>}
      <p className="text-[11px] leading-5 text-muted-foreground">
        Mínimo de {r.minN} jogos por formato antes de qualquer conclusão. O Elo continua em produção; um desafiante só é promovido com
        evidência prospectiva (IC95 da diferença acima de zero). Nenhuma meta de acerto é declarada sem esses dados.
      </p>
    </>}
  </Card>;
}
