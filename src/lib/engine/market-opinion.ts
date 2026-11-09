import type {QuoteResult} from "@/lib/polymarket/market-data";
import type {TransparentAssessment} from "@/lib/engine/transparent-assessment";
import {pickDisplay} from "@/lib/pick-display";

/**
 * Market quotes are independent context, not a hidden replacement for a
 * historical model. Normalize the inverse EXE cutable asks because their sum
 * may exceed 100%. Never claim a calibrated live probability from this.
 */
export type MarketOpinion={
  implied1:number;implied2:number;
  historical1:number|null;gapPercentagePoints:number|null;
  relationship:"aligned"|"conflict"|"unknown";
  status:"live"|"upcoming";
  marketFavorite:"team1"|"team2"|null;
  headline:string;reason:string;
  bots:Array<{mode:"ai";pick:"team1"|"team2"|null;reason:string}>;
};
const FRESH_MS=120_000;
export function marketOpinion(
  quote:QuoteResult|null|undefined,
  matchId:string,
  status:"live"|"upcoming",
  assessment:TransparentAssessment|null|undefined,
  now:number,
):MarketOpinion|null{
  if(!quote||quote.matchId!==matchId||quote.fixtureStatus!==status||
    quote.status!=="open"||!quote.tradeable||
    !quote.team1||!quote.team2||
    !Number.isFinite(now)||!Number.isFinite(Date.parse(quote.capturedAt))||
    now-Date.parse(quote.capturedAt)>FRESH_MS||
    Date.parse(quote.capturedAt)>now+120_000)return null;
  const a=quote.team1.decimalOdds,b=quote.team2.decimalOdds;
  if(!Number.isFinite(a)||!Number.isFinite(b)||a<=1||b<=1)return null;
  const impliedA=1/a,impliedB=1/b,total=impliedA+impliedB;
  if(!Number.isFinite(total)||total<=0)return null;
  const implied1=impliedA/total,implied2=impliedB/total;
  const marketFavorite=Math.abs(implied1-.5)<.04?null:implied1>.5?"team1":"team2";
  const historical1=assessment?.kind==="recorded_model"?assessment.probability1:null;
  const gapPercentagePoints=historical1===null?null:
    Math.round(Math.abs(implied1-historical1)*1000)/10;
  // Unvalidated Elo can be compared numerically, but must not be treated
  // as a confirmed model-vs-market disagreement or a public bot pick.
  const independentSide=pickDisplay(assessment).side;
  const aligned=marketFavorite!==null&&independentSide===marketFavorite;
  const relationship=marketFavorite===null||independentSide===null?"unknown":
    aligned?"aligned":"conflict";
  // The market never decides the bot's choice.
  const independent=assessment?.botViews.find(v=>v.mode==="ai");
  const bots:MarketOpinion["bots"]=[{
    mode:"ai",pick:independentSide,
    reason:independentSide
      ?(independent?.evidence.join(" ")??"Modelo pré-jogo com validação temporal.")
      :"Sem palpite validado; odds do mercado não substituem evidência independente.",
  }];
  const marketNote=status==="live"?"Preço do mercado DURANTE a série, não previsão estatística baseada no placar. "
    :"Preço atual do mercado pré-jogo. ";
  // Same side but a big gap is not "agreement": say which one is more confident (designer review 2026-11-09).
  const pickedModel=independentSide===null||historical1===null?null:independentSide==="team1"?historical1:1-historical1;
  const pickedMarket=independentSide===null?null:independentSide==="team1"?implied1:implied2;
  const pp=(x:number)=>(Math.round(x*1000)/10).toLocaleString("pt-BR",{maximumFractionDigits:1});
  const headline=relationship==="conflict"?"Modelo e mercado discordam":
    relationship==="aligned"?(pickedModel!==null&&pickedMarket!==null&&Math.abs(pickedMarket-pickedModel)>=0.1
      ?(pickedMarket>pickedModel?"Mesmo lado; mercado mais confiante (+":"Mesmo lado; modelo mais confiante (+")+pp(Math.abs(pickedMarket-pickedModel))+" pp)"
      :"Modelo e mercado concordam"):"Mercado indica favoritismo; histórico não confirma";
  return {
    implied1,implied2,historical1,gapPercentagePoints,
    relationship,status,marketFavorite,headline,
    reason:marketNote+
      "Percentuais Polymarket são probabilidades implícitas normalizadas de ofertas ASK, sujeitos a spread, liquidez e taxas. "+
      (gapPercentagePoints!==null&&gapPercentagePoints>=15
        ?"Divergência de "+gapPercentagePoints.toLocaleString("pt-BR",{maximumFractionDigits:1})+" pontos percentuais."+
          (historical1!==null&&Math.max(historical1,1-historical1)<0.55?" Não tratar o modelo quase 50/50 como consenso.":"")
        :"Não considerar a odd como motivo único para escolher um vencedor."),
    bots,
  };
}
