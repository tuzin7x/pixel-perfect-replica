import type {PregameInsight} from "./pregame";

/** All percentages in this fallback are EXPLORATORY, never calibrated win probabilities.
 * Model forecasts override this estimate when they were registered pregame.
 * No market price, team brand or VRS position may influence the estimate.
 */
export type PublicBotView={
  mode:"sniper"|"analyst"|"underdog";
  side:"team1"|"team2"|null;
  label:string;
  evidence:string[];
};
export type TransparentAssessment={
  probability1:number;
  probability2:number;
  kind:"recorded_model"|"exploratory_form"|"neutral";
  evidenceCount:number;
  confidence:"moderada"|"baixa"|"indeterminada";
  summary:string;
  botViews:PublicBotView[];
};
const round=(x:number)=>Math.round(x*1000)/1000;
const smooth=(wins:number,played:number)=> (wins+4)/(played+8);
export function assessPregame(insight:PregameInsight, team1:string,team2:string):TransparentAssessment{
  const f1=insight.form1,f2=insight.form2;
  const enough=f1.played>=3&&f2.played>=3;
  const ranked=insight.rank1&&insight.rank2;
  const model=insight.probability1!==null
    &&Number.isFinite(insight.probability1);
  // Conservative estimate from actual ten most recent registered series,
  // with 8 pseudogames centered at 50/50 per side. No rank/odds weighting.
  let p=.5,kind:TransparentAssessment["kind"]="neutral";
  if(model){
    p=insight.probability1!;
    kind="recorded_model";
  } else if(enough){
    const fDiff=smooth(f1.wins,f1.played)-smooth(f2.wins,f2.played);
    const since1=f1.last30Days.played>=3?smooth(f1.last30Days.wins,f1.last30Days.played):.5;
    const since2=f2.last30Days.played>=3?smooth(f2.last30Days.wins,f2.last30Days.played):.5;
    const delta=.8*fDiff+.2*(since1-since2);
    // Convert a descriptive form index to a restrained directional score.
    // Never advertise this fallback as a calibrated win probability.
    p=Math.max(.44,Math.min(.56,.5+delta*.23));
    kind=Math.abs(p-.5)>=.012?"exploratory_form":"neutral";
  }
  p=round(p);
  const material=kind==="recorded_model"?.04:.035;
  const lean=Math.abs(p-.5)>=material;
  const side=p>.5?"team1" as const:"team2" as const;
  const leader=p>.5?team1:team2;
  const reasons=[
    f1.played?team1+": "+f1.wins+" vitórias nos últimos "+f1.played+" resultados registrados.":team1+": sem amostra recente verificada.",
    f2.played?team2+": "+f2.wins+" vitórias nos últimos "+f2.played+" resultados registrados.":team2+": sem amostra recente verificada.",
  ];
  if(insight.h2h.total>=2)
    reasons.push("Confrontos diretos documentados: "+insight.h2h.team1Wins+" a "+insight.h2h.team2Wins+" em "+insight.h2h.total+" séries.");
  const views:PublicBotView[]=[
    {mode:"sniper",side:kind==="recorded_model"&&
      Math.max(p,1-p)>=.68&&f1.played>=10&&f2.played>=10?side:null,
      label:"Sniper",evidence:["Exige modelo pré-jogo e vantagem forte (≥68%), com 10 resultados recentes por equipe."]},
    {mode:"analyst",side:lean?side:null,label:"Analista",
      evidence:[...reasons,"Sem usar preços de mercado nem prestígio da organização."]},
    {mode:"underdog",side:kind==="recorded_model"&&ranked&&
      Math.abs(insight.rank1!.position-insight.rank2!.position)>=12&&
      ((insight.rank1!.position>insight.rank2!.position&&p>=.54)||
       (insight.rank2!.position>insight.rank1!.position&&p<=.46))?side:null,
      label:"Caçador de Zebras",
      evidence:["Ranking Valve identifica apenas qual lado é azarão; a decisão exige que o modelo de resultados favoreça esse lado."]},
  ];
  const evidenceCount=(f1.played>=3?1:0)+(f2.played>=3?1:0)+
    (insight.h2h.total>=2?1:0)+(model?1:0);
  const confidence=model?"moderada":enough?"baixa":"indeterminada";
  const summary=lean
    ?(kind==="recorded_model"?"Modelo registrado antes do jogo favorece ":"Forma histórica exploratória inclina para ")+leader+
      ". Avaliar elenco, vetos e notícias antes de confiar."
    :kind==="recorded_model"
      ?"O modelo registrado não encontrou vantagem significativa. Isso não garante um jogo 50/50."
      :kind==="exploratory_form"
        ?"As amostras recentes são limitadas e não apontam vantagem consistente."
        :"Não foi possível estimar a chance de vitória: faltam resultados confiáveis para ambas as equipes. O valor neutro interno não é uma previsão de 50/50.";
  return {
    probability1:p,probability2:round(1-p),kind,evidenceCount,
    confidence,summary,botViews:views,
  };
}
