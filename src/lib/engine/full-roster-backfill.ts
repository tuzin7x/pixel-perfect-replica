/**
 * Incremental import of CS2 players from official PandaScore team identities.
 * A team is eligible only if it is already present in the CS2 match catalog
 * with a verified provider ID. This never assumes a FACEIT alias is the same person.
 */
export type TeamLink={entity_id:string;external_id:string};

/** A local team mapped to two different upstream IDs is not a verified
 * identity. Exclude it rather than attributing the wrong professional roster.
 */
export function unambiguousProviderTeams<T extends TeamLink>(rows:readonly T[]):
  {teams:T[];conflictedIds:string[]}{
  const byTeam=new Map<string,T>();
  const conflicts=new Set<string>();
  for(const row of rows){
    if(!/^\d{1,18}$/.test(row.external_id))continue;
    const prior=byTeam.get(row.entity_id);
    if(prior&&prior.external_id!==row.external_id)conflicts.add(row.entity_id);
    else if(!prior)byTeam.set(row.entity_id,row);
  }
  return {teams:[...byTeam.values()].filter(r=>!conflicts.has(r.entity_id)),
    conflictedIds:[...conflicts].sort()};
}

function takeAfter<T extends {entity_id:string}>(
  sorted:readonly T[],after:string,limit:number,
):T[] {
  if(!sorted.length||limit<=0)return [];
  const index=sorted.findIndex(item=>item.entity_id>after);
  const start=index<0?0:index;
  return Array.from({length:Math.min(limit,sorted.length)},(_,i)=>
    sorted[(start+i)%sorted.length]!);
}

export function chooseFullRosterBatch<T extends TeamLink>(
  candidates:readonly T[],
  activeCounts:ReadonlyMap<string,number>,
  upcomingTeamIds:ReadonlySet<string>,
  lastUrgentId:string,
  lastGeneralId:string,
  maxCount=12,
):{selected:T[];urgent:T[];general:T[];nextUrgent:string;
    nextGeneral:string;missing:number;total:number}{
  if(!Number.isInteger(maxCount)||maxCount<1||maxCount>20)
    throw new Error("Limite de importação por ciclo inválido.");
  const valid=candidates.filter(c=>/^\d{1,18}$/.test(c.external_id))
    .sort((a,b)=>a.entity_id.localeCompare(b.entity_id));
  const missing=valid.filter(c=>(activeCounts.get(c.entity_id)??0)<5);
  const high=missing.filter(c=>upcomingTeamIds.has(c.entity_id));
  const ordinary=missing.filter(c=>!upcomingTeamIds.has(c.entity_id));
  const urgent=takeAfter(high,lastUrgentId,Math.min(4,maxCount));
  const general=takeAfter(ordinary,lastGeneralId,maxCount-urgent.length);
  // When one queue is exhausted, fill the remaining slots from the other
  // without using an already-selected team twice.
  const seen=new Set([...urgent,...general].map(c=>c.entity_id));
  const extra=takeAfter(
    high.filter(c=>!seen.has(c.entity_id)),
    urgent.at(-1)?.entity_id??lastUrgentId,
    maxCount-urgent.length-general.length);
  const selected=[...urgent,...general,...extra];
  return {
    selected,urgent:[...urgent,...extra],general,
    nextUrgent:extra.at(-1)?.entity_id??urgent.at(-1)?.entity_id??lastUrgentId,
    nextGeneral:general.at(-1)?.entity_id??lastGeneralId,
    missing:missing.length,total:valid.length,
  };
}
