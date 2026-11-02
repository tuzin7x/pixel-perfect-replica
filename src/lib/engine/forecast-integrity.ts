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
  if(started!==prior)return {ok:false,reason:"kickoff_changed"};
  if(registered>=started)return {ok:false,reason:"recorded_after_kickoff"};
  return {ok:true};
}
