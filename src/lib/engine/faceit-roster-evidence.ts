import type {FaceitTeamEvidence} from "./enriched-learning";

/** FACEIT matchmaking performance of independently verified players is
 * a roster-level proxy, NEVER claimed to be the professional team's winrate.
 * Every value has an as-of time derived from both providers' observations.
 */
export type SourcedRosterMember={
  teamId:string;playerId:string;observedAt:string;
  sourceId:string;leftAt:string|null;
};
export type FaceitPlayerObservation={
  playerId:string;observedAt:string;
  metrics:Array<{name:string;value:string}>;
};
const DAY=86_400_000;
const asTime=(s:string)=>Date.parse(s);
const validRate=(v:unknown)=>{
  if(typeof v!=="string")return null;
  const n=Number(v.replace("%","").replace(",","."));
  return Number.isFinite(n)&&n>=0&&n<=100?n/100:null;
};
function playerStats(rows:FaceitPlayerObservation["metrics"]){
  const match=rows.find(x=>/^Matches$/i.test(x.name));
  const rate=rows.find(x=>/^Win Rate\s*%?$/i.test(x.name));
  const matches=Number(match?.value);
  const winRate=validRate(rate?.value);
  return Number.isInteger(matches)&&matches>=20&&matches<=100000&&
    winRate!==null?{matches,winRate}:null;
}
function latest<T extends {observedAt:string}>(
  rows:T[],at:number,age:number,
):T|null{
  for(let i=rows.length-1;i>=0;i--){
    const t=asTime(rows[i]!.observedAt);
    if(Number.isFinite(t)&&t<=at&&at-t<=age)return rows[i]!;
  }
  return null;
}
/** Derive as-of team observations only when >=5 identified players are
 * currently listed by PandaScore, have FACEIT stats >=20 matches each,
 * and both provider observations are <=30 days old.
 * Unverified proposed FACEIT candidates never enter this function.
 */
export function deriveFaceitRosterEvidence(
  rosters:SourcedRosterMember[],
  snapshots:FaceitPlayerObservation[],
  now=Date.now(),
):FaceitTeamEvidence[]{
  if(!Number.isFinite(now))return [];
  const byPlayer=new Map<string,FaceitPlayerObservation[]>();
  for(const row of snapshots){
    const t=asTime(row.observedAt);
    if(!row.playerId||!Number.isFinite(t)||t>now)continue;
    const group=byPlayer.get(row.playerId)??[];
    group.push(row);byPlayer.set(row.playerId,group);
  }
  for(const group of byPlayer.values())
    group.sort((a,b)=>asTime(a.observedAt)-asTime(b.observedAt));
  const byTeam=new Map<string,SourcedRosterMember[]>();
  for(const r of rosters){
    const t=asTime(r.observedAt);
    if(!r.teamId||!r.playerId||r.sourceId!=="pandascore"||
      r.leftAt!==null||!Number.isFinite(t)||t>now)continue;
    const group=byTeam.get(r.teamId)??[];
    group.push(r);byTeam.set(r.teamId,group);
  }
  const byPlayerRoster=new Map<string,SourcedRosterMember[]>();
  for(const members of byTeam.values())for(const r of members){
    const known=byPlayerRoster.get(r.playerId)??[];
    known.push(r);byPlayerRoster.set(r.playerId,known);
  }
  const output:FaceitTeamEvidence[]=[];
  for(const [teamId,members] of byTeam){
    const ids=new Set(members.map(r=>r.playerId));
    if(ids.size<5)continue;
    const times=[...new Set([
      ...members.map(r=>asTime(r.observedAt)),
      ...[...ids].flatMap(id=>(byPlayer.get(id)??[])
        .map(s=>asTime(s.observedAt))),
    ])].filter(t=>Number.isFinite(t)&&t<=now).sort((a,b)=>a-b);
    for(const at of times){
      // Later roster observations do not prove older membership.
      const active=new Map<string,SourcedRosterMember>();
      for(const r of members){
        const time=asTime(r.observedAt);
        if(time>at||at-time>30*DAY)continue;
        const prev=active.get(r.playerId);
        if(!prev||asTime(prev.observedAt)<time)active.set(r.playerId,r);
      }
      if(active.size<5||active.size>8)continue;
      // A player provisionally listed for two clubs at the same as-of time
      // cannot be counted in either organization's strength.
      if([...active.keys()].some(playerId=>
        (byPlayerRoster.get(playerId)??[]).some(r=>
          r.teamId!==teamId&&asTime(r.observedAt)<=at&&
          at-asTime(r.observedAt)<=30*DAY)))continue;
      const rows=[...active.keys()].flatMap(playerId=>{
        const event=latest(byPlayer.get(playerId)??[],at,30*DAY);
        const stats=event?playerStats(event.metrics):null;
        return stats?[stats]:[];
      });
      if(rows.length<5)continue;
      const winRate=rows.reduce((sum,r)=>sum+r.winRate,0)/rows.length;
      const matchesPlayed=Math.min(...rows.map(r=>r.matches));
      // This is an observed FACEIT-player roster average, not team-level FACEIT.
      output.push({
        teamId,observedAt:new Date(at).toISOString(),
        matchesPlayed,winRate,sourceKind:"player_roster_average",
      });
    }
  }
  return output;
}
