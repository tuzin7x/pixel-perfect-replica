/**
 * Pure settlement rules shared by every automatic path (scheduled_full,
 * scheduled_live, browser_live). They only decide OUTCOME columns; recorded
 * probabilities, odds and stakes are never inputs that get rewritten.
 */
import {kickoffDriftAccepted,snapshotTeam1Outcome,verifyForecastIntegrity} from "./forecast-integrity";
import {isCompleteSeriesScore} from "./series";

export type SettlementMatch={
  status:string;scheduled_at:string|null;
  format?:string|null;
  team1_id:string|null;team2_id:string|null;
  team1_score:number|null;team2_score:number|null;
};

/** A final, unequivocal official result: finished, two distinct teams, a
 * known series format (BO1/BO3/BO5) and a complete score consistent with it
 * (BO1 1-0, BO3 2-0/2-1, BO5 3-x). A partial or format-less score never
 * qualifies: the record waits instead of being scored. */
export function officialWinner(m:SettlementMatch|null|undefined):string|null{
  if(!m||m.status!=="finished")return null;
  if(!m.team1_id||!m.team2_id||m.team1_id===m.team2_id)return null;
  const format=(m.format??"").toUpperCase();
  if(format!=="BO1"&&format!=="BO3"&&format!=="BO5")return null;
  if(!isCompleteSeriesScore(m))return null;
  return m.team1_score!>m.team2_score!?m.team1_id:m.team2_id;
}

export type PickSettlementDecision=
  {action:"wait";reason:"no_result"|"postponed_same_kickoff"|"postponed_unknown_kickoff"|"missing_identity"|"kickoff_pending"}|
  {action:"void";reason:"cancelled"|"kickoff_changed"|"team_reassigned"}|
  {action:"settle";winnerTeamId:string};

export function pickSettlementDecision(
  pick:{predicted_team_id:string;scheduled_at:string;created_at:string;
    team1_id?:unknown;team2_id?:unknown},
  match:SettlementMatch,
):PickSettlementDecision{
  if(match.status==="cancelled")return {action:"void",reason:"cancelled"};
  // A selected team alone cannot establish fixture identity: its opponent may
  // have been replaced. Never reconstruct the original pair from mutable slots.
  const a=pick.team1_id,b=pick.team2_id;
  if(typeof a!=="string"||typeof b!=="string"||!a||!b||a===b)
    return {action:"wait",reason:"missing_identity"};
  if(!match.team1_id||!match.team2_id)return {action:"wait",reason:"no_result"};
  if(!((match.team1_id===a&&match.team2_id===b)||(match.team1_id===b&&match.team2_id===a))||
    ![a,b].includes(pick.predicted_team_id))
    return {action:"void",reason:"team_reassigned"};
  // PandaScore clears the old kickoff for an unannounced postponement. That
  // missing time is not a confirmed reschedule and must not void the record.
  if(match.status==="postponed"&&match.scheduled_at===null)
    return {action:"wait",reason:"postponed_unknown_kickoff"};
  const same=Date.parse(pick.scheduled_at)===Date.parse(match.scheduled_at??"")||
    kickoffDriftAccepted(pick.scheduled_at,match.scheduled_at,pick.created_at);
  // A moved kickoff is only final once the fixture has really FINISHED: a temporary
  // provider reschedule, or a false "running" that later goes back to postponed (pick
  // 3a0368d1, 2026-11-09), must not void a pick for good (fill-once). A live fixture
  // cannot be settled anyway, so waiting costs nothing (bug review 2026-11-09).
  if(!same)return match.status==="finished"
    ?{action:"void",reason:"kickoff_changed"}:{action:"wait",reason:"kickoff_pending"};
  // A postponement alone is never a loss nor a void: the pick waits until the
  // provider confirms a new kickoff (then void) or a final result.
  if(match.status==="postponed")return {action:"wait",reason:"postponed_same_kickoff"};
  const winner=officialWinner(match);
  return winner?{action:"settle",winnerTeamId:winner}:{action:"wait",reason:"no_result"};
}

export type PredictionResolution=
  {ok:true;winnerTeamId:string;outcome:0|1}|
  {ok:false;reason:string};

/** Resolve an immutable forecast only for the same fixture it was made for.
 * `outcome` is the result of the SNAPSHOT's team 1 (the side of the recorded
 * probability), not of the fixture's current slot 1: the provider may have
 * swapped the same two teams. Mirror of `protect_prediction` (migration 0162). */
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
  const outcome=snapshotTeam1Outcome(row.inputs_snapshot,winner);
  // Unreachable after the integrity check (the winner is one of the pair); never guess a side.
  if(outcome===null)return {ok:false,reason:"team_reassigned"};
  return {ok:true,winnerTeamId:winner,outcome};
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

/** Worker-bound jobs (scheduled/managed runs, browser refresh, settlement)
 * cannot outlive ~30s after their response, so a row still "running" after
 * 3 minutes lost its worker. Keeping them "running" for 20 minutes blocked
 * every other scheduled run through the overlap guard. Long manual/backfill
 * jobs keep the 20-minute rule. */
export const WORKER_JOB_TYPES=["scheduled_live","scheduled_full","scheduled_history",
  "scheduled_history_2026","scheduled_history_cs2","scheduled_rosters","scheduled_settlement","manual_settlement","browser_live","roster_backfill_job","scheduled_research",
  // ML dataset read (heavy-job slot, 2026-11-09): an HTTP request bounded by the workflow's 180 s curl limit.
  "ml_dataset",
  // Data agents, incremental since 2026-11-09 (20-s budget per call, model-agents.server.ts).
  "model_agents"] as const;
export const WORKER_JOB_STALE_MS=3*60_000;
export const WORKER_STALE_MESSAGE=
  "Interrompida: a execução não registrou conclusão em 3 minutos (worker encerrado antes do fim). Registro preservado; a próxima execução continua o trabalho.";
export function staleJobsByType(
  rows:Array<{id:string;status:string;started_at:string;job_type?:string|null}>,now:number,
):{id:string;message:string}[]{
  return rows.flatMap(r=>{
    if(r.status!=="running")return [];
    const at=Date.parse(r.started_at);
    if(!Number.isFinite(at))return [];
    const worker=(WORKER_JOB_TYPES as readonly string[]).includes(r.job_type??"");
    const limit=worker?WORKER_JOB_STALE_MS:STALE_JOB_MS;
    return now-at>limit?[{id:r.id,message:worker?WORKER_STALE_MESSAGE:STALE_JOB_MESSAGE}]:[];
  });
}
