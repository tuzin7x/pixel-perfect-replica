/** Confirmed PandaScore roster *observations*, NOT starting lineups.
 * Both separate teams must have five to ten uniquely identified players,
 * and observations must have been made BEFORE the model forecast was saved.
 */
export type RosterObservation={
  team_id:string;observed_at:string;player_ids:unknown;
};
export const VERIFIED_ROSTER_MAX_AGE_MS=14*86400_000;
const rosterIds=(raw:unknown):Set<string>|null=>{
  if(!Array.isArray(raw)||raw.length<5||raw.length>10||
    !raw.every(v=>typeof v==="string"&&v.length>0))return null;
  const ids=new Set(raw as string[]);
  return ids.size===raw.length?ids:null;
};
export function verifiedRosterPairAt(
  rows:readonly RosterObservation[],team1:string,team2:string,asOf:number,
):boolean{
  if(!team1||!team2||team1===team2||!Number.isFinite(asOf))return false;
  const latest=new Map<string,{observed:number;ids:Set<string>}>();
  for(const r of rows){
    if(r.team_id!==team1&&r.team_id!==team2)continue;
    const observed=Date.parse(r.observed_at);
    if(!Number.isFinite(observed)||observed>asOf||
      asOf-observed>VERIFIED_ROSTER_MAX_AGE_MS)continue;
    const ids=rosterIds(r.player_ids);
    if(!ids)continue;
    const previous=latest.get(r.team_id);
    if(!previous||previous.observed<observed)
      latest.set(r.team_id,{observed,ids});
  }
  const a=latest.get(team1)?.ids,b=latest.get(team2)?.ids;
  if(!a||!b)return false;
  // A player allegedly on both current rosters is unresolved identity/transfer
  // evidence, not an independent corroboration.
  return ![...a].some(id=>b.has(id));
}
