import type {QuoteResult} from "@/lib/polymarket/market-data";
import type {TransparentAssessment} from "@/lib/engine/transparent-assessment";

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
  bots:Array<{mode:"sniper"|"analyst"|"underdog";pick:"team1"|"team2"|null;reason:string}>;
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
  const independentSide=historical1!==null&&Math.abs(historical1-.5)>=.06
    ?historical1>.5?"team1":"team2":null;
  const independentConfidence=assessment?.kind==="recorded_model"&&
    historical1!==null&&Math.max(historical1,1-historical1)>=.68;
  const aligned=marketFavorite!==null&&independentSide===marketFavorite;
  const relationship=marketFavorite===null||independentSide===null?"unknown":
    aligned?"aligned":"conflict";
  const bots:MarketOpinion["bots"]=[
    {mode:"sniper",pick:aligned&&independentConfidence?marketFavorite:null,
      reason:aligned&&independentConfidence
        ?"Mercado e modelo histórico concordam, e a evidência estatística é forte."
        :"Sem confirmação forte e independente para um palpite Sniper."},
    {mode:"analyst",pick:independentSide??(
      assessment?.evidenceCount&&assessment.evidenceCount>=2&&
      marketFavorite&&Math.max(implied1,implied2)>=.70?marketFavorite:null),
      reason:independentSide
        ?aligned?"ESSE É MEU PALPITE pela estimativa histórica: confirmação pelo mercado."
          :"ESSE É MEU PALPITE pelo histórico, mas o mercado discorda. Confiança reduzida."
        :assessment?.evidenceCount&&assessment.evidenceCount>=2&&marketFavorite&&
          Math.max(implied1,implied2)>=.70
          ?"LEITURA PROVISÓRIA AO VIVO: o mercado favorece este lado, mas o histórico ainda não confirma a vantagem. Não é convicção técnica nem percentual calibrado."
          :"O histórico não mostrou vantagem suficiente. Sem escolha independente apenas pelas odds."},
    {mode:"underdog",pick:marketFavorite&&independentSide&&
      marketFavorite!==independentSide?independentSide:null,
      reason:marketFavorite&&independentSide&&marketFavorite!==independentSide
        ?"ESSE É MEU PALPITE de zebra pelo modelo histórico, contra o mercado; exige cautela."
        :"Nenhuma zebra comprovada por resultados reais."},
  ];
  // Keep the three independent historical/editorial opinions visible.
  // Market comparison may change in-play but never rewrite a model choice.
  if(assessment?.botViews?.length){
    for(const bot of bots){
      const independent=assessment.botViews.find(view=>view.mode===bot.mode);
      if(!independent)continue;
      bot.pick=independent.side;
      bot.reason=independent.evidence.join(" ");
    }
  }
  const marketNote=status==="live"?"Preço do mercado DURANTE a série, não previsão estatística baseada no placar. "
    :"Preço atual do mercado pré-jogo. ";
  const headline=relationship==="conflict"?"Modelo e mercado discordam":
    relationship==="aligned"?"Modelo e mercado concordam":"Mercado indica favoritismo; histórico não confirma";
  return {
    implied1,implied2,historical1,gapPercentagePoints,
    relationship,status,marketFavorite,headline,
    reason:marketNote+
      "Percentuais Polymarket são probabilidades implícitas normalizadas de ofertas ASK, sujeitos a spread, liquidez e taxas. "+
      (gapPercentagePoints!==null&&gapPercentagePoints>=15
        ?"Divergência de "+gapPercentagePoints.toFixed(1)+" pontos percentuais. Não tratar o modelo quase 50/50 como consenso."
        :"Não considerar a odd como motivo único para escolher um vencedor."),
    bots,
  };
}
