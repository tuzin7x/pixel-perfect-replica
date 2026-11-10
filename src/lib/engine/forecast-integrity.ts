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
/** `swapped`: the fixture still holds the SAME two teams of the snapshot, but
 * the provider moved them to the other slots. The recorded probability is
 * always the snapshot's team 1, so a reader that needs a side or an outcome
 * must orient by the snapshot (`snapshotTeam1Outcome`,
 * `probabilitiesOnFixtureSlots`), never by `matches.team1_id`. */
export type ForecastIntegrityResult=
  {ok:true;swapped:boolean}|{ok:false;reason:"missing_snapshot"|"team_reassigned"|
  "kickoff_changed"|"invalid_time"|"recorded_after_kickoff"};
const snapshotPair=(snapshot:unknown):[string,string]|null=>{
  if(!snapshot||typeof snapshot!=="object"||Array.isArray(snapshot))return null;
  const {team1Id:a,team2Id:b}=snapshot as ForecastSnapshot;
  return typeof a==="string"&&typeof b==="string"&&a&&b&&a!==b?[a,b]:null;
};
/** Where the snapshot's pair sits on the fixture's current slots. Only the
 * same two teams count (owner-approved 2026-11-10: about 5% of the finished
 * Elo forecasts never resolved because the provider swapped team 1 <-> team
 * 2); a fixture where a team was really replaced is `null`, as before.
 * Mirrored by the `protect_prediction` trigger (migration 0162). */
export function snapshotPairOrientation(snapshot:unknown,team1Id:unknown,team2Id:unknown):"same"|"swapped"|null{
  const pair=snapshotPair(snapshot);
  if(!pair)return null;
  if(pair[0]===team1Id&&pair[1]===team2Id)return "same";
  if(pair[0]===team2Id&&pair[1]===team1Id)return "swapped";
  return null;
}
/** Outcome of the recorded probability: 1 when the snapshot's team 1 won, 0
 * when its team 2 won, `null` when the winner is not one of the two. */
export function snapshotTeam1Outcome(snapshot:unknown,winnerTeamId:unknown):0|1|null{
  const pair=snapshotPair(snapshot);
  if(!pair||typeof winnerTeamId!=="string")return null;
  return winnerTeamId===pair[0]?1:winnerTeamId===pair[1]?0:null;
}
/** Display only: the two recorded numbers placed on the fixture's CURRENT
 * slots (turned when the pair is swapped). Any other case keeps the stored
 * order, as before. */
export function probabilitiesOnFixtureSlots(
  row:{team1_win_prob:unknown;team2_win_prob:unknown;inputs_snapshot:unknown},
  fixture:{team1_id:unknown;team2_id:unknown},
):{team1:number;team2:number}{
  const a=Number(row.team1_win_prob),b=Number(row.team2_win_prob);
  return snapshotPairOrientation(row.inputs_snapshot,fixture.team1_id,fixture.team2_id)==="swapped"
    ?{team1:b,team2:a}:{team1:a,team2:b};
}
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
  const pair=snapshotPairOrientation(saved,input.team1Id,input.team2Id);
  if(!pair)return {ok:false,reason:"team_reassigned"};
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
  return {ok:true,swapped:pair==="swapped"};
}
