/**
 * Pure settlement rules shared by every automatic path (scheduled_full,
 * scheduled_live, browser_live). They only decide OUTCOME columns; recorded
 * probabilities, odds and stakes are never inputs that get rewritten.
 */
import {kickoffDriftAccepted,verifyForecastIntegrity} from "./forecast-integrity";

export type SettlementMatch={
  status:string;scheduled_at:string|null;
  team1_id:string|null;team2_id:string|null;
  team1_score:number|null;team2_score:number|null;
};

/** A final, unequivocal official result: finished, two distinct teams,
 * integer scores and no tie. A partial (live) score never qualifies. */
export function officialWinner(m:SettlementMatch|null|undefined):string|null{
  if(!m||m.status!=="finished")return null;
  if(!m.team1_id||!m.team2_id||m.team1_id===m.team2_id)return null;
  if(!Number.isInteger(m.team1_score)||!Number.isInteger(m.team2_score))return null;
  if(m.team1_score===m.team2_score)return null;
  return m.team1_score!>m.team2_score!?m.team1_id:m.team2_id;
}

export type PickSettlementDecision=
  {action:"wait";reason:"no_result"|"postponed_same_kickoff"}|
  {action:"void";reason:"cancelled"|"kickoff_changed"|"team_reassigned"}|
  {action:"settle";winnerTeamId:string};

export function pickSettlementDecision(
  pick:{predicted_team_id:string;scheduled_at:string;created_at:string},
  match:SettlementMatch,
):PickSettlementDecision{
  if(match.status==="cancelled")return {action:"void",reason:"cancelled"};
  const same=Date.parse(pick.scheduled_at)===Date.parse(match.scheduled_at??"")||
    kickoffDriftAccepted(pick.scheduled_at,match.scheduled_at,pick.created_at);
  if(!same)return {action:"void",reason:"kickoff_changed"};
  if(![match.team1_id,match.team2_id].includes(pick.predicted_team_id))
    return {action:"void",reason:"team_reassigned"};
  // A postponement alone is never a loss nor a void: the pick waits until the
  // provider confirms a new kickoff (then void) or a final result.
  if(match.status==="postponed")return {action:"wait",reason:"postponed_same_kickoff"};
  const winner=officialWinner(match);
  return winner?{action:"settle",winnerTeamId:winner}:{action:"wait",reason:"no_result"};
}

export type PredictionResolution=
  {ok:true;winnerTeamId:string;outcome:0|1}|
  {ok:false;reason:string};

/** Resolve an immutable forecast only for the same fixture it was made for. */
export function predictionResolution(
  row:{created_at:string;team1_win_prob:unknown;inputs_snapshot:unknown},
  match:SettlementMatch,
):PredictionResolution{
  const winner=officialWinner(match);
  if(!winner)return {ok:false,reason:"no_official_result"};
  const integrity=verifyForecastIntegrity({
    createdAt:row.created_at,scheduledAt:match.scheduled_at,
    team1Id:match.team1_id,team2Id:match.team2_id,snapshot:row.inputs_snapshot,
  });
  if(!integrity.ok)return {ok:false,reason:integrity.reason};
  const p=Number(row.team1_win_prob);
  if(!Number.isFinite(p)||p<0||p>1)return {ok:false,reason:"invalid_probability"};
  return {ok:true,winnerTeamId:winner,outcome:winner===match.team1_id?1:0};
}

/** A job still "running" after this long has lost its worker (timeout). */
export const STALE_JOB_MS=20*60_000;
export function staleJobIds(
  rows:Array<{id:string;status:string;started_at:string}>,now:number,maxAgeMs=STALE_JOB_MS,
):string[]{
  return rows.filter(r=>r.status==="running"&&Number.isFinite(Date.parse(r.started_at))&&
    now-Date.parse(r.started_at)>maxAgeMs).map(r=>r.id);
}
export const STALE_JOB_MESSAGE=
  "Tempo limite: a execução não registrou conclusão em 20 minutos e foi encerrada automaticamente (registro preservado).";
