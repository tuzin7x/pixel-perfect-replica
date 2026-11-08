/**
 * Prediction settlement and publication must not rely on mutable match slots.
 * Official providers may reassign teams, swap their positions, or move kickoff.
 * Falsely settling a forecast after a reassignment would contaminate winrate.
 */
export type ForecastSnapshot={
  team1Id?:unknown;team2Id?:unknown;fixtureScheduledAt?:unknown;
};
export type ForecastIntegrityInput={
  createdAt:unknown;scheduledAt:unknown;
  team1Id:unknown;team2Id:unknown;
  snapshot:unknown;
};
export type ForecastIntegrityResult=
  {ok:true}|{ok:false;reason:"missing_snapshot"|"team_reassigned"|
  "kickoff_changed"|"invalid_time"|"recorded_after_kickoff"};
/** Providers overwrite the planned kickoff with the real start time, and CS2
 * schedules slip both ways within the same day (a series that follows a
 * delayed one starts hours later; an early slot starts before the planned
 * time). A record made before BOTH the planned and the real start is still a
 * genuine pre-match record for that same fixture, so a move of up to this
 * limit in either direction is tolerated (owner-approved 2026-11-08: ~10% of
 * pregame picks were being voided by same-day slips, some by 91 seconds).
 * Bigger moves (another day) stay invalid. */
export const KICKOFF_DRIFT_TOLERANCE_MS=6*3600_000;
export function kickoffDriftAccepted(planned:unknown,actual:unknown,recordedAt:unknown):boolean{
  if(typeof planned!=="string"||typeof actual!=="string"||typeof recordedAt!=="string")return false;
  const p=Date.parse(planned),a=Date.parse(actual),r=Date.parse(recordedAt);
  if(!Number.isFinite(p)||!Number.isFinite(a)||!Number.isFinite(r))return false;
  if(r>=p||r>=a)return false;
  return Math.abs(a-p)<=KICKOFF_DRIFT_TOLERANCE_MS;
}
export function verifyForecastIntegrity(input:ForecastIntegrityInput):
  ForecastIntegrityResult{
  const shot=input.snapshot;
  if(!shot||typeof shot!=="object"||Array.isArray(shot))
    return {ok:false,reason:"missing_snapshot"};
  const saved=shot as ForecastSnapshot;
  if(typeof saved.team1Id!=="string"||typeof saved.team2Id!=="string"||
    typeof saved.fixtureScheduledAt!=="string"||
    !saved.team1Id||!saved.team2Id)
    return {ok:false,reason:"missing_snapshot"};
  if(saved.team1Id!==input.team1Id||saved.team2Id!==input.team2Id||
    saved.team1Id===saved.team2Id)
    return {ok:false,reason:"team_reassigned"};
  if(typeof input.scheduledAt!=="string"||
    typeof input.createdAt!=="string")
    return {ok:false,reason:"invalid_time"};
  const started=Date.parse(input.scheduledAt);
  const prior=Date.parse(saved.fixtureScheduledAt);
  const registered=Date.parse(input.createdAt);
  if(!Number.isFinite(started)||!Number.isFinite(prior)||
    !Number.isFinite(registered))
    return {ok:false,reason:"invalid_time"};
  if(started!==prior&&!kickoffDriftAccepted(saved.fixtureScheduledAt,input.scheduledAt,input.createdAt))
    return {ok:false,reason:"kickoff_changed"};
  if(registered>=started)return {ok:false,reason:"recorded_after_kickoff"};
  return {ok:true};
}
