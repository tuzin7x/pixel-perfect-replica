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
  basis?:"model"|"form"|"ranking"|"hypothesis";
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
  } else if(f1.played>0||f2.played>0){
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
  // Opinions are different from risk-approved picks: low-information games
  // receive explicitly labelled hypotheses, never fabricated percentages.
  const formGap=smooth(f1.wins,f1.played)-smooth(f2.wins,f2.played);
  const modelSide:("team1"|"team2")|null=model&&Math.abs(p-.5)>.0005?
    p>.5?"team1":"team2":null;
  const formSide:("team1"|"team2")|null=
    (f1.played>0||f2.played>0)&&Math.abs(formGap)>.0001?
    formGap>0?"team1":"team2":null;
  const h2hSide:("team1"|"team2")|null=insight.h2h.total>0&&
    insight.h2h.team1Wins!==insight.h2h.team2Wins?
    insight.h2h.team1Wins>insight.h2h.team2Wins?"team1":"team2":null;
  const rankSide:("team1"|"team2")|null=ranked&&
    insight.rank1!.position!==insight.rank2!.position?
    insight.rank1!.position<insight.rank2!.position?"team1":"team2":null;
  // Never represent this as competitive intelligence. If *nothing* is
  // verifiable, a stable nominal tiebreak only satisfies the explicitly
  // requested recreational opinion; it has no predictive value.
  const hypothesis:("team1"|"team2")=
    team1.localeCompare(team2,"pt-BR",{sensitivity:"base"})<=0?"team1":"team2";
  const main=modelSide??formSide??h2hSide??rankSide??hypothesis;
  const opposite=(x:"team1"|"team2")=>x==="team1"?"team2" as const:"team1" as const;
  const basis:PublicBotView["basis"]=modelSide?"model":
    formSide||h2hSide?"form":rankSide?"ranking":"hypothesis";
  const zebra=rankSide?opposite(rankSide):formSide?opposite(formSide):
    modelSide?opposite(modelSide):opposite(main);
  const hypothetical="Hipótese sem dados competitivos: desempate nominal determinístico. Sem capacidade preditiva comprovada, percentual ou stake.";
  const reasons=[
    f1.played?team1+": "+f1.wins+" vitórias em "+f1.played+" séries registradas.":
      team1+": nenhum resultado histórico verificado nesta amostra.",
    f2.played?team2+": "+f2.wins+" vitórias em "+f2.played+" séries registradas.":
      team2+": nenhum resultado histórico verificado nesta amostra.",
  ];
  if(insight.h2h.total>0)
    reasons.push("Confrontos diretos: "+insight.h2h.team1Wins+" a "+
      insight.h2h.team2Wins+" em "+insight.h2h.total+" séries.");
  const strong=modelSide!==null&&Math.max(p,1-p)>=.68&&
    f1.played>=10&&f2.played>=10;
  const views:PublicBotView[]=[
    {mode:"sniper",side:main,label:"Sniper",basis,evidence:[
      strong?"O modelo registrado aponta ampla diferença, ainda sujeita a erro.":
        "Palpite provisório do Sniper; NÃO atende ao filtro de entrada de alta precisão.",
      ...(basis==="hypothesis"?[hypothetical]:
        basis==="ranking"?["Ranking Valve: contexto, não probabilidade.",...reasons]:reasons),
    ]},
    {mode:"analyst",side:main,label:"Analista",basis,evidence:[
      basis==="hypothesis"?hypothetical:
        basis==="ranking"?"Preferência baseada apenas na hierarquia Valve, sem chance calibrada.":
        "Opinião orientada por resultados reais, independente das cotações.",
      ...reasons,
    ]},
    {mode:"underdog",side:zebra,label:"Caçador de Zebras",
      basis:rankSide?"ranking":formSide||modelSide?"form":"hypothesis",
      evidence:[
        rankSide?
          "Contraponto à equipe melhor posicionada na Valve; isto não comprova valor de aposta.":
          formSide||modelSide?
            "Contraponto ao favorito da forma/modelo, sem prova de que seja azarão do mercado.":
            hypothetical,
        ...reasons,
      ]},
  ];
  const evidenceCount=Number(f1.played>0)+Number(f2.played>0)+
    Number(insight.h2h.total>0)+Number(model)+Number(Boolean(rankSide));
  const confidence=model?"moderada":enough?"baixa":"indeterminada";
  const leader=main==="team1"?team1:team2;
  const summary=basis==="hypothesis"?
    "Nenhuma vantagem verificável: as três escolhas são hipóteses recreativas, não previsões calibradas.":
    model?"Modelo pré-jogo indica "+leader+"; todos os filtros exibem seu ponto de vista.":
    "Dados históricos ou ranking sugerem "+leader+"; leitura exploratória de baixa confiança.";
  return {
    probability1:p,probability2:round(1-p),kind,evidenceCount,
    confidence,summary,botViews:views,
  };
}
