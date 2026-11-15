import type {PregameInsight} from "./pregame";
import {gradeEvidence,rankingFresh,RANK_CONFLICT_GAP,type EvidenceGrade} from "./evidence-level";
import {consensusSide,CONSENSUS_ELO_MIN,CONSENSUS_V6_MIN} from "./consensus";

/** One evidence-led CS2 AI opinion. It is not a language model pretending
 * to have watched games, nor a recalculation from market odds.
 * Historic form is an exploratory INDEX; only registered pregame
 * probability snapshots may be presented as statistical forecasts.
 */
/** pt-BR percentage number with one decimal (no "%"). */
const fmtPctBr=(x:number)=>(Math.round(x*1000)/10).toLocaleString("pt-BR",{maximumFractionDigits:1});

export type PublicBotView={
  mode:"ai"|"sniper"|"analyst"|"underdog";
  side:"team1"|"team2"|null;
  label:string;evidence:string[];
  /** "moderate": recorded Elo >= MODERATE_MIN_P with enough sample but no
   * independent evidence channel (historical backtest: 65,1% in 1.637 series). */
  basis?:"model"|"consensus"|"moderate"|"form"|"ranking"|"hypothesis";
  /** "consensus" (Alta confiança): recorded Elo >= 60% AND the independent V6
   * tier-aware Elo >= 65% on the same side, plus the moderate sample gates
   * (engine/consensus.ts; retrospective test 73,9% in 482 series). */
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
  /** True only if a recorded model passed a real temporal holdout. Old cached assessments omit this and must not yield a public pick. */
  validatedModel?:boolean;
  /** Named *research* direction, never a public betting recommendation.
   * Kept separate from botViews[].side and from the immutable WinRate ledger. */
  researchSide?:"team1"|"team2"|null;
  researchBasis?:"recorded_elo"|"verified_form"|null;
  /** V6 team1 probability used by the consensus tier (display/audit only). */
  consensusProbability1?:number|null;
  /** Why a recorded Elo giving a side >= MODERATE_MIN_P backs no tier (display only, review
   * 2026-11-14): the sample gates (R15: MODERATE_MIN_SERIES series per team and MODERATE_MIN_RECENT
   * in 90 days) or a fresh Valve ranking contradiction. Null otherwise; old cached assessments omit it. */
  eloBlock?:"short_sample"|"rank_conflict"|null;
  /** When the assessment itself chooses no side: the same deterministic rubric (evidence-level.ts) graded for
   * each side, so a side chosen ELSEWHERE (the recorded p11 lean, an ML or ensemble pick) shows the evidence
   * of that choice instead of "Nenhuma equipe escolhida" (owner report 2026-11-15). Display/audit only: it
   * never chooses a side, tier or gate. Absent when the assessment has a side; old cached ones omit it. */
  evidenceIfChosen?:{team1:EvidenceGrade;team2:EvidenceGrade}|null;
};
export type AssessOptions={
  asOf?:number;modelValidated?:boolean;lineupsVerified?:boolean;
  rostersVerified?:boolean;
};
const round=(p:number)=>Math.round(p*1000)/1000;
const smooth=(wins:number,n:number)=>(wins+4)/(n+8);
/** Cold-start thresholds (explicit, tested). */
export const FORM_MIN_SERIES=3;
export const COLD_START_MIN_SERIES=1;
/** Smoothed-rate gap needed for a preliminary lean with 1-2 series. The
 * Beta(4,4) prior shrinks towards 50%, so 2-0 vs 0-2 (gap .2) leans, while
 * 1-0 vs 0-1 (gap .111) or 2-0 vs 1-1 (gap .1) do not. */
export const COLD_START_MIN_GAP=.12;
/** Moderate tier (amber): recorded Elo probability for the side and the
 * sample gates of the evidence rubric, without the independent channel.
 * Chosen from the walk-forward backtest of 8.102 finished series
 * (2026-03..2026-11): >=60% + >=5 series + >=2 in 90 days hit 65,1% (n=1.637). */
export const MODERATE_MIN_P=.60;
export const MODERATE_MIN_SERIES=5;
export const MODERATE_MIN_RECENT=2;

export const PICK_PROBABILITY_BANDS=["moderate","strong","very_strong"] as const;
export type PickProbabilityBand=typeof PICK_PROBABILITY_BANDS[number];
export const PICK_PROBABILITY_BAND_LABELS:Record<PickProbabilityBand,string>={
  moderate:"Moderado",strong:"Forte",very_strong:"Muito forte",
};

/** Display-only band of the already chosen side's recorded probability.
 * Do not round first, select a side, or treat the band as evidence/validation.
 */
export function pickProbabilityBand(p:unknown):PickProbabilityBand|null{
  if(typeof p!=="number"||!Number.isFinite(p)||p<MODERATE_MIN_P||p>=1)return null;
  return p>=.70?"very_strong":p>=.65?"strong":"moderate";
}

/** Read a recorded forecast for an existing selection; never choose a side. */
export function recordedSideProbability(kind:unknown,raw:unknown,side:"team1"|"team2"|null|undefined):number|null{
  if(kind!=="recorded_model"||(side!=="team1"&&side!=="team2"))return null;
  const p=typeof raw==="number"?raw:typeof raw==="string"&&raw.trim()?Number(raw):NaN;
  if(!Number.isFinite(p)||p<=0||p>=1)return null;
  return side==="team1"?p:1-p;
}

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
    if(Math.abs(p-.5)>=.05){side=p>.5?"team1":"team2";basis="model";}
  }else if(formAvailable){
    p=round(Math.max(.44,Math.min(.56,.5+gap*.23)));
    kind=Math.abs(p-.5)>=.012?"exploratory_form":"neutral";
    if(Math.abs(gap)>=.08){side=gap>0?"team1":"team2";basis="form";}
  }else if(coldStart&&Math.abs(gap)>=COLD_START_MIN_GAP){
    kind="preliminary";
    side=gap>0?"team1":"team2";basis="form";
  }
  // No always-pick fallback. Tiny Elo gaps, a single H2H result or ranking
  // alone are useful context, NOT a recommendation. A skipped pick is an
  // expected outcome, never a reason to invent a side.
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
  // Audit Z4: an absent side names its real cause. Only an evaluated forecast can say "no edge";
  // without one the edge was not evaluated (that is not a lack of team data).
  const shortSample=Math.min(f1.played,f2.played)<MODERATE_MIN_SERIES;
  if(!side)reasons.push(kind==="recorded_model"
    ?"Previsão registrada equilibrada: nenhum lado com vantagem estatística suficiente para ser escolhido."
    :shortSample?"Histórico curto e sem previsão registrada do modelo: sem base para escolher um lado."
    :"Sem previsão registrada do modelo para este confronto: a vantagem estatística não foi avaliada (o histórico das equipes existe).");
  else if(kind==="preliminary")reasons.push(
    "Amostra mínima: tendência apenas para investigação, sem palpite recomendado.");
  else if(basis==="form")reasons.push(
    "Índice exploratório de forma, sem calibração estatística validada.");
  const gradeInput={
    kind,form1:f1,form2:f2,h2hTotal:insight.h2h.total,
    rank1:insight.rank1,rank2:insight.rank2,rankingDate:insight.rankingDate,
    asOf:opts.asOf??Date.now(),modelValidated:opts.modelValidated,
    lineupsVerified:opts.lineupsVerified,
    rostersVerified:opts.rostersVerified,
  };
  const evidenceGrade=gradeEvidence({...gradeInput,side});
  const evidenceIfChosen=side||kind==="neutral"?null:{
    team1:gradeEvidence({...gradeInput,side:"team1"}),team2:gradeEvidence({...gradeInput,side:"team2"})};
  // Public recommendation gate is STRICTER than an internal directional lean:
  // require an actual registered model, a validated temporal holdout,
  // >=58% independent probability and MEDIUM verified pre-game evidence.
  // Odds never influence the side.
  // An exploratory/low-grade lean remains descriptive research, not a pick.
  const recommended=kind==="recorded_model"&&basis==="model"&&side!==null&&
    opts.modelValidated===true&&evidenceGrade.level>=2&&Math.max(p,1-p)>=.58;
  const sampleOk=Math.min(f1.played,f2.played)>=MODERATE_MIN_SERIES&&
    Math.min(f1.last90Days.played,f2.last90Days.played)>=MODERATE_MIN_RECENT;
  // A fresh Valve ranking that strongly contradicts the side blocks it too.
  const rankConflict=Boolean(side&&insight.rank1&&insight.rank2&&rankingFresh(insight.rankingDate,opts.asOf??Date.now())&&
    ((side==="team1"?insight.rank1.position-insight.rank2.position:insight.rank2.position-insight.rank1.position)>=RANK_CONFLICT_GAP));
  // Alta confiança: two independent rating models agree on the recorded side.
  const consensus=!recommended&&kind==="recorded_model"&&side!==null&&sampleOk&&!rankConflict&&
    consensusSide(p,insight.consensusP1)===side;
  const moderate=!recommended&&!consensus&&kind==="recorded_model"&&side!==null&&
    Math.max(p,1-p)>=MODERATE_MIN_P&&sampleOk&&!rankConflict;
  const chosenSide=recommended||consensus||moderate?side:null;
  // >= 60% with a side and still no tier: only the sample gates or the ranking can block it (the
  // moderate tier needs nothing else), so the texts name that cause, never "no edge" (review 2026-11-14).
  const eloBlock=kind==="recorded_model"&&side!==null&&chosenSide===null&&Math.max(p,1-p)>=MODERATE_MIN_P
    ?!sampleOk?"short_sample" as const:rankConflict?"rank_conflict" as const:null:null;
  // An unvalidated model direction can still be useful to inspect. It must
  // remain visibly experimental: no green pick, stake, winrate or claimed
  // reliability. Historical form needs >=5 verified series per team and
  // >=2 recent series each, plus a meaningful smoothed win-rate gap.
  const researchFromModel=kind==="recorded_model"&&side!==null&&
    Math.max(p,1-p)>=.55&&evidenceGrade.level>=1;
  const researchFromForm=kind==="exploratory_form"&&side!==null&&
    Math.min(f1.played,f2.played)>=3&&
    Math.min(f1.last90Days.played,f2.last90Days.played)>=2&&
    Math.abs(gap)>=.08&&evidenceGrade.level>=1;
  const researchSide=!recommended&&!consensus&&!moderate&&(researchFromModel||researchFromForm)?side:null;
  const researchBasis=researchSide
    ?researchFromModel?"recorded_elo" as const:"verified_form" as const:null;
  const confidence=recommended||consensus?"moderada":side?"baixa":"indeterminada";
  if(consensus){
    const v6=insight.consensusP1!;const pv6=side==="team1"?v6:1-v6;
    reasons.push("ALTA CONFIANÇA: dois modelos independentes concordam — Elo registrado "+
      fmtPctBr(Math.max(p,1-p))+"% (mín. "+CONSENSUS_ELO_MIN*100+"%) e Elo V6 por tier "+
      fmtPctBr(pv6)+"% (mín. "+CONSENSUS_V6_MIN*100+"%), com amostra suficiente. "+
      "No backtest cronológico esta regra acertou cerca de 71% (teste: 73,9% em 482 séries).");
  }else if(moderate)reasons.push(
    "PALPITE MODERADO: modelo registrado com "+fmtPctBr(Math.max(p,1-p))+
    "% e amostra suficiente, sem fonte independente (ranking/elenco). No backtest histórico esta regra acertou cerca de 65%.");
  else if(!recommended)reasons.push(
    "SEM PALPITE: exige previsão de modelo registrada e validada em holdout temporal, probabilidade >=58% e evidência média ou alta. "+
    "Não preencher lacunas com ranking, H2H isolado ou odds.");
  const summary=consensus?
    "7x Intelligence AI: palpite de alta confiança em "+(side==="team1"?team1:team2)+
    " (dois modelos independentes concordam). Não há garantia de vitória.":
    moderate?
    "7x Intelligence AI: palpite moderado em "+(side==="team1"?team1:team2)+
    " (modelo pré-jogo, evidência baixa). Não há garantia de vitória.":
    recommended?
    "7x Intelligence AI: "+(chosenSide==="team1"?team1:team2)+
    " é a seleção do modelo pré-jogo, com evidência verificada. Não há garantia de vitória.":
    "7x Intelligence AI: sem palpite recomendado. "+
    (eloBlock?"O Elo registrado dá "+fmtPctBr(Math.max(p,1-p))+"% para "+(side==="team1"?team1:team2)+", mas "+
      (eloBlock==="short_sample"?"o histórico é curto para um palpite (mínimo de "+MODERATE_MIN_SERIES+" séries por equipe e "+
        MODERATE_MIN_RECENT+" nos últimos 90 dias).":"o ranking Valve recente contradiz fortemente esse lado."):
      side?"Existe apenas uma tendência fraca ou exploratória, insuficiente para selecionar uma equipe.":
      kind==="recorded_model"?"A previsão registrada não deu vantagem suficiente a nenhum lado."
      :"Sem previsão registrada do modelo: vantagem não avaliada.");
  const view:PublicBotView={
    mode:"ai",side:chosenSide,label:"7x Intelligence AI",
    basis:recommended?"model":consensus?"consensus":moderate?"moderate":"hypothesis",evidence:reasons,
  };
  return {
    probability1:p,probability2:round(1-p),kind,
    evidenceCount:Number(f1.played>0)+Number(f2.played>0)+
      Number(insight.h2h.total>0)+Number(model)+
      Number(Boolean(insight.rank1&&insight.rank2)),
    confidence,summary,botViews:[view],
    evidenceGrade,validatedModel:kind==="recorded_model"&&opts.modelValidated===true,
    researchSide,researchBasis,
    consensusProbability1:typeof insight.consensusP1==="number"?insight.consensusP1:null,
    eloBlock,evidenceIfChosen,
  };
}
