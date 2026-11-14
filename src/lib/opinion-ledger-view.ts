/**
 * Pure rules for the "Todos os palpites" ledger view (tested). Every number
 * comes from the recorded pre-game opinions: winrate only over won+lost,
 * abstentions/voids/pending never in the denominator, and units/ROI only for
 * rows that carried BOTH a pre-game price and a stake fixed before kickoff.
 * `pregame_opinions` stores at most a reference odd and never a stake, so for
 * these rows units/ROI stay unavailable — nothing is estimated.
 */
import {normalizeSearch} from "@/lib/board-view";
import {PICK_PROBABILITY_BANDS,PICK_PROBABILITY_BAND_LABELS,pickProbabilityBand,
  recordedSideProbability,type PickProbabilityBand} from "./engine/transparent-assessment";

export type OpinionOutcome="pending"|"won"|"lost"|"void"|"abstained";
export type OpinionKind="recorded_model"|"exploratory_form"|"preliminary"|"neutral";
export type OpinionLite={
  id:string;outcome:OpinionOutcome;kind:string;format:string|null;
  scheduledAt:string;settledAt:string|null;
  team1Name:string;team2Name:string;tournament:string|null;
  referenceOdds:number|null;
  /** Unrounded chosen-side model probability from the immutable opinion. */
  recordedProbability?:number|null;
  /** Consensus row whose two recorded models both gave the side >= 70%. */
  elite?:boolean;
  /** Never present in pregame_opinions today; kept explicit so the rule is visible. */
  stake?:number|null;
};
export type OpinionFilters={
  format:"all"|"BO1"|"BO3"|"BO5";
  kind:"all"|"recorded_model"|"consensus"|"consensus_elite"|"ml"|"ensemble"|"moderate"|"lean"|"exploratory_form"|"preliminary";
  q:string;
  /** Inclusive ISO instants on scheduled_at (kickoff). */
  from:string|null;to:string|null;
};
export const NO_FILTERS:OpinionFilters={format:"all",kind:"all",q:"",from:null,to:null};

export const KIND_LABEL:Record<string,string>={
  recorded_model:"Modelo",consensus:"Alta confiança",consensus_elite:"Elite (2 modelos ≥70%)",ml:"Palpite ML",ensemble:"Palpite ensemble",moderate:"Palpite moderado",lean:"Inclinação (p11)",exploratory_form:"Forma (exploratório)",preliminary:"Leitura preliminar",neutral:"Sem lado",
};

/** Applies every filter except status (status chips count over this set). */
export function filterOpinions<T extends OpinionLite>(rows:readonly T[],f:OpinionFilters):T[]{
  const q=normalizeSearch(f.q);
  const from=f.from?Date.parse(f.from):NaN;const to=f.to?Date.parse(f.to):NaN;
  return rows.filter(r=>{
    if(f.format!=="all"&&(r.format??"").toUpperCase()!==f.format)return false;
    if(f.kind==="consensus_elite"){if(!r.elite)return false;}
    else if(f.kind!=="all"&&r.kind!==f.kind)return false;
    const at=Date.parse(r.scheduledAt);
    if(Number.isFinite(from)&&!(at>=from))return false;
    if(Number.isFinite(to)&&!(at<=to))return false;
    if(q){
      const hay=normalizeSearch([r.team1Name,r.team2Name,r.tournament??""].join(" "));
      if(!q.split(" ").every(w=>hay.includes(w)))return false;
    }
    return true;
  });
}

export type OpinionStatsView={
  total:number;picks:number;won:number;lost:number;pending:number;voids:number;abstained:number;
  resolved:number;winrate:number|null;
  /** Rows with a recorded reference odd (comparison only). */
  withReferenceOdds:number;
  /** Resolved rows with BOTH a pre-game odd and a stake > 0: base of units/ROI. */
  priced:number;units:number|null;roi:number|null;
};

export function opinionStats(rows:readonly OpinionLite[]):OpinionStatsView{
  const s:OpinionStatsView={total:0,picks:0,won:0,lost:0,pending:0,voids:0,abstained:0,resolved:0,
    winrate:null,withReferenceOdds:0,priced:0,units:null,roi:null};
  let units=0,staked=0;
  for(const r of rows){
    s.total++;
    if(r.outcome==="abstained"){s.abstained++;continue;}
    s.picks++;
    if(r.outcome==="won")s.won++;else if(r.outcome==="lost")s.lost++;
    else if(r.outcome==="void")s.voids++;else s.pending++;
    const odd=r.referenceOdds;
    if(odd!==null&&Number.isFinite(odd)&&odd>1)s.withReferenceOdds++;
    // A quoted odd is not an actual virtual stake; never infer 1 unit.
    const stake=typeof r.stake==="number"&&Number.isFinite(r.stake)?r.stake:0;
    if((r.outcome==="won"||r.outcome==="lost")&&stake>0&&odd!==null&&Number.isFinite(odd)&&odd>1){
      s.priced++;staked+=stake;units+=r.outcome==="won"?stake*(odd-1):-stake;
    }
  }
  s.resolved=s.won+s.lost;
  s.winrate=s.resolved?s.won/s.resolved:null;
  if(s.priced){s.units=Math.round(units*1000)/1000;s.roi=staked>0?units/staked:null;}
  return s;
}

/** Per analysis kind (the bot's evidence tier), always in a fixed order. */
export function statsByKind(rows:readonly OpinionLite[]):Array<{kind:string;label:string;stats:OpinionStatsView}>{
  return (["consensus","consensus_elite","recorded_model","ml","ensemble","moderate","lean","exploratory_form","preliminary"] as const).map(kind=>({
    kind,label:KIND_LABEL[kind]!,stats:opinionStats(rows.filter(r=>kind==="consensus_elite"?r.elite===true:r.kind===kind)),
  }));
}

/** Extract only the original recorded model/selection, including void records
 * whose historical probability still exists. Never use mutable fixture slots,
 * results, odds, form indexes or a percentage rounded for display.
 */
export function recordedOpinionProbability(row:{
  kind:unknown;basis:unknown;inputs:unknown;
  team1_id:unknown;team2_id:unknown;picked_team_id:unknown;
  recorded_at:unknown;scheduled_at:unknown;
},now:number):number|null{
  if(row.kind!=="recorded_model"||(row.basis!=="model"&&row.basis!=="consensus"&&row.basis!=="moderate"&&row.basis!=="ml"&&row.basis!=="ensemble"&&row.basis!=="lean")||
    typeof row.team1_id!=="string"||!row.team1_id||
    typeof row.team2_id!=="string"||!row.team2_id||row.team1_id===row.team2_id||
    typeof row.recorded_at!=="string"||typeof row.scheduled_at!=="string")return null;
  const recorded=Date.parse(row.recorded_at),kickoff=Date.parse(row.scheduled_at);
  if(!Number.isFinite(now)||!Number.isFinite(recorded)||!Number.isFinite(kickoff)||recorded>=kickoff||recorded>now)return null;
  const side=row.picked_team_id===row.team1_id?"team1":row.picked_team_id===row.team2_id?"team2":null;
  const inputs=row.inputs;
  if(!inputs||typeof inputs!=="object"||Array.isArray(inputs))return null;
  return recordedSideProbability(row.kind,(inputs as Record<string,unknown>)["probability1"],side);
}

export type ProbabilityBandStats={band:PickProbabilityBand|null;label:string;range:string;stats:OpinionStatsView};
const BAND_RANGES:Record<PickProbabilityBand,string>={
  moderate:"60% a <65%",strong:"65% a <70%",very_strong:"≥70%",
};

export function statsByProbabilityBand(rows:readonly OpinionLite[]):ProbabilityBandStats[]{
  const bands=[...PICK_PROBABILITY_BANDS,null];
  return bands.map(band=>({
    band,label:band?PICK_PROBABILITY_BAND_LABELS[band]:"Sem faixa",
    range:band?BAND_RANGES[band]:"Sem probabilidade elegível ou abaixo de 60%",
    stats:opinionStats(rows.filter(r=>pickProbabilityBand(r.recordedProbability)===band)),
  }));
}

export function statusMatches(outcome:OpinionOutcome,status:string):boolean{
  return status==="all"?outcome!=="abstained":outcome===status;
}

/** Cumulative winrate over resolved picks, in settlement order (real series only). */
export function winrateSeries(rows:readonly OpinionLite[]):Array<{n:number;at:string;won:number;lost:number;winrate:number}>{
  let won=0,lost=0;
  return rows
    .filter(r=>(r.outcome==="won"||r.outcome==="lost"))
    .map(r=>({r,at:r.settledAt??r.scheduledAt}))
    .sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)||a.r.id.localeCompare(b.r.id))
    .map(({r,at},i)=>{
      if(r.outcome==="won")won++;else lost++;
      return {n:i+1,at,won,lost,winrate:Math.round(won/(won+lost)*1000)/1000};
    });
}

/** What the money columns may say for one row. */
export function moneyCell(r:Pick<OpinionLite,"outcome"|"referenceOdds"|"stake">):
  {kind:"units";units:number}|{kind:"reference";odds:number}|{kind:"none"}{
  const odd=r.referenceOdds;
  const stake=typeof r.stake==="number"&&Number.isFinite(r.stake)?r.stake:0;
  if(odd!==null&&Number.isFinite(odd)&&odd>1&&stake>0&&(r.outcome==="won"||r.outcome==="lost"))
    return {kind:"units",units:Math.round((r.outcome==="won"?stake*(odd-1):-stake)*100)/100};
  if(odd!==null&&Number.isFinite(odd)&&odd>1)return {kind:"reference",odds:odd};
  return {kind:"none"};
}
