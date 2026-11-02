import type {QuoteResult} from "@/lib/polymarket/market-data";
import type {TransparentAssessment} from "@/lib/engine/transparent-assessment";
import {marketOpinion} from "@/lib/engine/market-opinion";

export function MarketAnalysisPanel({matchId,status,quote,assessment,team1,team2,score}:{
  matchId:string;status:"live"|"upcoming";quote:QuoteResult|undefined;
  assessment:TransparentAssessment|undefined;team1:string;team2:string;
  score?:{team1:number|null;team2:number|null};
}){
  const reading=marketOpinion(quote,matchId,status,assessment,Date.now());
  if(!reading)return <div className="rounded-lg border p-3 text-xs text-muted-foreground">
    {status==="live"?"Análise ao vivo: aguardando preço de mercado válido e recente.":
      "Comparação histórica x mercado indisponível nesta consulta."}
    {" "}Não presumimos odds nem placar em tempo real.
  </div>;
  const pct=(n:number)=>(n*100).toFixed(1)+"%";
  const team=(v:"team1"|"team2"|null)=>v==="team1"?team1:v==="team2"?team2:null;
  return <section className="space-y-3 rounded-lg border border-primary/30 bg-primary/5 p-3">
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-xs font-bold">
        {status==="live"?"AO VIVO · Leitura atual dos bots":"Confronto de análises"}
      </h3>
      <span className="text-[10px] font-semibold text-primary">
        {reading.relationship==="conflict"?"DIVERGÊNCIA":reading.relationship==="aligned"?"CONVERGÊNCIA":"SEM CONFIRMAÇÃO"}
      </span>
    </div>
    <p className="text-xs font-semibold">{reading.headline}</p>
    {status==="live"&&score&&Number.isInteger(score.team1)&&Number.isInteger(score.team2)&&
      <p className="text-[11px] leading-5 text-muted-foreground">
        Placar confirmado da série: {team1} {score.team1} a {score.team2} {team2}.
        {" "}Isso descreve o andamento, mas não é uma probabilidade calculada pelo modelo.
      </p>}
    <div className="grid grid-cols-2 gap-2 text-xs">
      <div className="rounded-md border bg-background/40 p-2">
        <p className="font-semibold">Mercado Polymarket {status==="live"?"ao vivo":""}</p>
        <p className="mt-1 font-mono font-bold tabular-nums">
          {pct(reading.implied1)} / {pct(reading.implied2)}
        </p>
        <p className="mt-1 text-[10px] text-muted-foreground">
          Favorito de mercado: {team(reading.marketFavorite)??"indefinido"}
        </p>
      </div>
      <div className="rounded-md border bg-background/40 p-2">
        <p className="font-semibold">Modelo histórico independente</p>
        <p className="mt-1 font-mono font-bold tabular-nums">
          {reading.historical1===null?"Sem probabilidade registrada":
            pct(reading.historical1)+" / "+pct(1-reading.historical1)}
        </p>
        <p className="mt-1 text-[10px] text-muted-foreground">
          {status==="live"?"Base calculada antes da partida":"Modelo gravado antes do jogo"}
        </p>
      </div>
    </div>
    <p className="text-[11px] leading-5 text-muted-foreground">{reading.reason}</p>
    <div className="grid gap-2 sm:grid-cols-3">
      {reading.bots.map(b=><div key={b.mode} className="rounded-md border bg-background/30 p-2">
        <p className="text-[11px] font-semibold">
          {b.mode==="sniper"?"Sniper":b.mode==="analyst"?"Analista":"Caçador de Zebras"}
        </p>
        <p className="mt-1 text-xs font-semibold">
          {b.pick?"ESSE É MEU PALPITE: "+team(b.pick):"Sem palpite independente"}
        </p>
        <p className="mt-1 text-[10px] leading-4 text-muted-foreground">{b.reason}</p>
      </div>)}
    </div>
    {status==="live"&&<p className="text-[10px] text-muted-foreground">
      A cotação muda pelo WebSocket, mas a análise histórica permanece congelada no início do jogo.
      Sem placar/mapas verificados em tempo real, não anunciamos um modelo in-play calibrado.
      Esta leitura não altera nem cria uma aposta pré-jogo no Bot WinRate.
    </p>}
  </section>;
}
