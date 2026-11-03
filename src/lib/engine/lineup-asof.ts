/**
 * Point-in-time lineup per fixture from dated roster observations.
 * Only observations made at or before kickoff count; later ones are
 * "future information" and never describe that game. Two different
 * player sets observed within a short window are a conflict, not a choice.
 */
export type RosterObservation={teamId:string;observedAt:string;playerIds:string[];sourceUrl:string};
export type LineupStatus="known_before"|"after_kickoff_only"|"missing"|"conflict"|"incomplete"|"stale";
export type LineupAsOf={
  status:LineupStatus;playerIds:string[];observedAt:string|null;sourceUrl:string|null;
  change:{added:string[];removed:string[]}|null;
};
const HOUR=3_600_000;
export const CONFLICT_WINDOW_MS=6*HOUR;
export const MAX_LINEUP_AGE_MS=30*24*HOUR;
const ms=(s:string)=>{const v=Date.parse(s);return Number.isFinite(v)?v:NaN;};
const sameSet=(a:string[],b:string[])=>{
  const x=new Set(a),y=new Set(b);
  return x.size===y.size&&[...x].every(v=>y.has(v));
};

export function lineupAsOf(obs:RosterObservation[],teamId:string,kickoffIso:string):LineupAsOf{
  const empty=(status:LineupStatus):LineupAsOf=>({status,playerIds:[],observedAt:null,sourceUrl:null,change:null});
  const kickoff=ms(kickoffIso);
  if(!teamId||!Number.isFinite(kickoff))return empty("missing");
  const mine=obs.filter(o=>o.teamId===teamId&&Number.isFinite(ms(o.observedAt)));
  const before=mine.filter(o=>ms(o.observedAt)<=kickoff)
    .sort((a,b)=>ms(b.observedAt)-ms(a.observedAt));
  if(!before.length)return empty(mine.length?"after_kickoff_only":"missing");
  const latest=before[0]!;
  const ids=[...new Set(latest.playerIds)];
  const at=ms(latest.observedAt);
  const conflicting=before.slice(1).some(o=>at-ms(o.observedAt)<=CONFLICT_WINDOW_MS&&
    !sameSet(o.playerIds,ids));
  const base={playerIds:ids,observedAt:latest.observedAt,sourceUrl:latest.sourceUrl};
  if(conflicting)return {...base,status:"conflict",change:null};
  const previous=before.find(o=>at-ms(o.observedAt)>CONFLICT_WINDOW_MS);
  const change=previous&&!sameSet(previous.playerIds,ids)?{
    added:ids.filter(id=>!previous.playerIds.includes(id)),
    removed:previous.playerIds.filter(id=>!ids.includes(id)),
  }:null;
  if(ids.length<5)return {...base,status:"incomplete",change};
  if(kickoff-at>MAX_LINEUP_AGE_MS)return {...base,status:"stale",change};
  return {...base,status:"known_before",change};
}

export type CoverageFixture={id:string;team1Id:string|null;team2Id:string|null;scheduledAt:string|null};
/** Counts distinct fixtures (duplicates from joins are collapsed by id). */
export function lineupCoverage(fixtures:CoverageFixture[],obs:RosterObservation[]):{
  fixtures:number;bothKnown:number;oneKnown:number;none:number;conflicts:number;futureOnly:number;
}{
  const unique=new Map(fixtures.map(f=>[f.id,f]));
  const out={fixtures:unique.size,bothKnown:0,oneKnown:0,none:0,conflicts:0,futureOnly:0};
  for(const f of unique.values()){
    const a=lineupAsOf(obs,f.team1Id??"",f.scheduledAt??"");
    const b=lineupAsOf(obs,f.team2Id??"",f.scheduledAt??"");
    const known=[a,b].filter(x=>x.status==="known_before").length;
    if(a.status==="conflict"||b.status==="conflict")out.conflicts++;
    if(a.status==="after_kickoff_only"||b.status==="after_kickoff_only")out.futureOnly++;
    if(known===2)out.bothKnown++;else if(known===1)out.oneKnown++;else out.none++;
  }
  return out;
}
