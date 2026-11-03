import type {PregameInsight} from "./pregame";
import {gradeEvidence,type EvidenceGrade} from "./evidence-level";

/** One evidence-led CS2 AI opinion. It is not a language model pretending
 * to have watched games, nor a recalculation from market odds.
 * Historic form is an exploratory INDEX; only registered pregame
 * probability snapshots may be presented as statistical forecasts.
 */
export type PublicBotView={
  mode:"ai"|"sniper"|"analyst"|"underdog";
  side:"team1"|"team2"|null;
  label:string;evidence:string[];
  basis?:"model"|"form"|"ranking"|"hypothesis";
};
export type TransparentAssessment={
  probability1:number;probability2:number;
  /** recorded_model: saved pregame probability (only kind shown as %).
   * exploratory_form: >=3 series per team, bounded form INDEX (not calibrated).
   * preliminary: 1-2 series for at least one team; directional lean only,
   * probability fields stay at 0.5 and must never be displayed as %.
   * neutral: no traceable evidence or no meaningful gap. */
  kind:"recorded_model"|"exploratory_form"|"preliminary"|"neutral";
  evidenceCount:number;
  confidence:"moderada"|"baixa"|"indeterminada";
  summary:string;botViews:PublicBotView[];
  /** Deterministic 0-3 evidence rubric (evidence-level.ts). Not a probability. */
  evidenceGrade?:EvidenceGrade;
};
export type AssessOptions={asOf?:number;modelValidated?:boolean;lineupsVerified?:boolean};
const round=(p:number)=>Math.round(p*1000)/1000;
const smooth=(wins:number,n:number)=>(wins+4)/(n+8);
/** Cold-start thresholds (explicit, tested). */
export const FORM_MIN_SERIES=3;
export const COLD_START_MIN_SERIES=1;
/** Smoothed-rate gap needed for a preliminary lean with 1-2 series. The
 * Beta(4,4) prior shrinks towards 50%, so 2-0 vs 0-2 (gap .2) leans, while
 * 1-0 vs 0-1 (gap .111) or 2-0 vs 1-1 (gap .1) do not. */
export const COLD_START_MIN_GAP=.12;

export function assessPregame(insight:PregameInsight,team1:string,team2:string,opts:AssessOptions={}):TransparentAssessment{
  const {form1:f1,form2:f2}=insight;
  const model=insight.probability1!==null&&Number.isFinite(insight.probability1)&&
    insight.probability1>0&&insight.probability1<1;
  const formAvailable=f1.played>=FORM_MIN_SERIES&&f2.played>=FORM_MIN_SERIES;
  const coldStart=!formAvailable&&
    f1.played>=COLD_START_MIN_SERIES&&f2.played>=COLD_START_MIN_SERIES;
  const gap=smooth(f1.wins,f1.played)-smooth(f2.wins,f2.played);
  let p=.5,kind:TransparentAssessment["kind"]="neutral";
  let side:"team1"|"team2"|null=null;
  let basis:PublicBotView["basis"]="hypothesis";
  if(model){
    p=round(insight.probability1!);
    kind="recorded_model";
    if(Math.abs(p-.5)>=.08){side=p>.5?"team1":"team2";basis="model";}
  }else if(formAvailable){
    p=round(Math.max(.44,Math.min(.56,.5+gap*.23)));
    kind=Math.abs(p-.5)>=.012?"exploratory_form":"neutral";
    if(Math.abs(gap)>=.08){side=gap>0?"team1":"team2";basis="form";}
  }else if(coldStart&&Math.abs(gap)>=COLD_START_MIN_GAP){
    kind="preliminary";
    side=gap>0?"team1":"team2";basis="form";
  }
  // Always-pick fallback (user requirement): when the stronger tiers leave no
  // side, choose with the best REAL signal still available, labelled as a
  // minimal lean (1 bar, no percentage). Order: recorded model direction,
  // smoothed results gap, H2H, dated Valve ranking. Never name/odds/order.
  let minimal=false;
  if(!side){
    const h2hGap=insight.h2h.team1Wins-insight.h2h.team2Wins;
    if(model&&p!==.5){side=p>.5?"team1":"team2";basis="model";}
    else if(gap!==0&&(f1.played>0||f2.played>0)){side=gap>0?"team1":"team2";basis="form";}
    else if(h2hGap!==0){side=h2hGap>0?"team1":"team2";basis="form";}
    else if(insight.rank1||insight.rank2){
      const a=insight.rank1?.position??Infinity,b=insight.rank2?.position??Infinity;
      if(a!==b){side=a<b?"team1":"team2";basis="ranking";}
    }
    if(side){minimal=true;if(kind!=="recorded_model")kind="preliminary";}
  }
  const reasons=[
    team1+": "+f1.wins+" vitórias em "+f1.played+" séries registradas.",
    team2+": "+f2.wins+" vitórias em "+f2.played+" séries registradas.",
  ];
  if(insight.h2h.total>0)
    reasons.push("H2H: "+insight.h2h.team1Wins+"–"+insight.h2h.team2Wins+
      " em "+insight.h2h.total+" séries.");
  if(insight.rank1&&insight.rank2)
    reasons.push("Ranking Valve: #"+insight.rank1.position+
      " / #"+insight.rank2.position+" (contexto, não probabilidade).");
  if(!side)reasons.push("Sem vantagem verificável: nenhuma equipe é escolhida por nome, ordem alfabética ou odd.");
  if(minimal)reasons.push(
    "Leitura mínima: vantagem pequena ou amostra curta ("+
    (basis==="model"?"direção do modelo registrado":basis==="ranking"?"ranking Valve datado":"resultados reais")+
    "). Palpite de baixa evidência, sem percentual.");
  else if(kind==="preliminary")reasons.push(
    "Estimativa preliminar com 1–2 séries por equipe: viés de vencedor, sem percentual, não validada nem calibrada.");
  else if(basis==="form")reasons.push(
    "Escolha de forma é exploratória, sem calibração estatística validada.");
  const confidence=model&&side&&!minimal?"moderada":side?"baixa":"indeterminada";
  const summary=side?("CS2 Intelligence AI: "+
    (side==="team1"?team1:team2)+(model?
      " lidera a previsão histórica registrada.":
      (minimal?" tem leve vantagem nos dados disponíveis (leitura mínima).":kind==="preliminary"?" tem leve vantagem em amostra mínima (estimativa preliminar).":
      " apresenta forma recente superior, apenas como leitura exploratória."))):
    "CS2 Intelligence AI: sem vantagem comprovada para selecionar uma equipe.";
  const view:PublicBotView={
    mode:"ai",side,label:"CS2 Intelligence AI",basis,evidence:reasons,
  };
  return {
    probability1:p,probability2:round(1-p),kind,
    evidenceCount:Number(f1.played>0)+Number(f2.played>0)+
      Number(insight.h2h.total>0)+Number(model)+
      Number(Boolean(insight.rank1&&insight.rank2)),
    confidence,summary,botViews:[view],
    evidenceGrade:gradeEvidence({
      side,kind,form1:f1,form2:f2,h2hTotal:insight.h2h.total,
      rank1:insight.rank1,rank2:insight.rank2,rankingDate:insight.rankingDate,
      asOf:opts.asOf??Date.now(),modelValidated:opts.modelValidated,
      lineupsVerified:opts.lineupsVerified,
    }),
  };
}
