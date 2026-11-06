/**
 * Rotating ingestion queues for provider-linked teams and players.
 * They change REQUEST ORDER only, never identity proof or model probabilities.
 */
export function chooseRosterBatch<T extends {entity_id:string}>(
  candidates:readonly T[], featuredMissing:ReadonlySet<string>,
  offset:number, maxCount=12, priorityLimit=4,
):{selected:T[];priority:T[];rotating:T[];rest:T[];index:number}{
  const priority=candidates.filter(c=>featuredMissing.has(c.entity_id))
    .slice(0,Math.min(priorityLimit,maxCount));
  const priorityIds=new Set(priority.map(c=>c.entity_id));
  const rest=candidates.filter(c=>!priorityIds.has(c.entity_id));
  const index=rest.length&&Number.isInteger(offset)&&offset>=0?offset%rest.length:0;
  const rotating=Array.from({
    length:Math.min(Math.max(0,maxCount-priority.length),rest.length),
  },(_,i)=>rest[(index+i)%rest.length]!);
  return {selected:[...priority,...rotating],priority,rotating,rest,index};
}

export function chooseFaceitBatch<T extends {id:string}>(
  priorityPool:readonly T[],regularRows:readonly T[],
  priorityOffset:number,priorityLimit=6,
):{selected:T[];priority:T[];offset:number}{
  const offset=priorityPool.length&&Number.isInteger(priorityOffset)&&priorityOffset>=0
    ?priorityOffset%priorityPool.length:0;
  const priority=Array.from({length:Math.min(priorityLimit,priorityPool.length)},
    (_,i)=>priorityPool[(offset+i)%priorityPool.length]!);
  const seen=new Set<string>();
  const selected=[...priority,...regularRows].filter(p=>{
    if(seen.has(p.id))return false;
    seen.add(p.id);return true;
  });
  return {selected,priority,offset};
}

/** Walk over a bounded page, skipping verified FACEIT links BEFORE spending
 * provider requests. `consumed` advances the stable general cursor across
 * linked rows too, so batches do not repeatedly scan the same players. */
export function takeUnlinkedFaceitPage<T extends {id:string}>(
  page:readonly T[],linked:ReadonlySet<string>,limit:number,
):{selected:T[];consumed:number}{
  const max=Math.max(0,Math.trunc(Number.isFinite(limit)?limit:0));
  if(!max)return {selected:[],consumed:0};
  const selected:T[]=[];
  let consumed=0;
  for(const player of page){
    consumed++;
    if(linked.has(player.id))continue;
    selected.push(player);
    if(selected.length>=max)break;
  }
  return {selected,consumed};
}

/** Teams to refresh before their next game: ordered by the soonest kickoff,
 * skipping teams with a fresh roster snapshot or without a provider link.
 * Request order only; it never changes evidence rules or probabilities. */
export function chooseKickoffTeams(
  matches:readonly {team1_id:string|null;team2_id:string|null;scheduled_at:string|null}[],
  fresh:ReadonlySet<string>, linked:ReadonlySet<string>, max=8,
):string[]{
  const out:string[]=[];const seen=new Set<string>();
  const sorted=[...matches].sort((a,b)=>Date.parse(a.scheduled_at??"")-Date.parse(b.scheduled_at??""));
  for(const m of sorted){
    for(const t of [m.team1_id,m.team2_id]){
      if(!t||seen.has(t))continue;
      seen.add(t);
      if(fresh.has(t)||!linked.has(t))continue;
      out.push(t);
      if(out.length>=max)return out;
    }
  }
  return out;
}
