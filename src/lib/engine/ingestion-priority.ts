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
  fresh:ReadonlySet<string>, linked:ReadonlySet<string>, max=KICKOFF_MAX_TEAMS,
  first:ReadonlySet<string>=new Set(),
):string[]{
  const order:string[]=[];const seen=new Set<string>();
  const sorted=[...matches].sort((a,b)=>Date.parse(a.scheduled_at??"")-Date.parse(b.scheduled_at??""));
  for(const m of sorted){
    for(const t of [m.team1_id,m.team2_id]){
      if(!t||seen.has(t))continue;
      seen.add(t);
      if(fresh.has(t)||!linked.has(t))continue;
      order.push(t);
    }
  }
  // Teams in `first` (no roster observation at all, game in the next 24h) go
  // before renewals; kickoff order is kept inside each group.
  return [...order.filter(t=>first.has(t)),...order.filter(t=>!first.has(t))].slice(0,Math.max(0,max));
}

/** Teams per kickoff-roster run (data-engineer review 2026-11-09: 8 left a
 * queue of ~39 teams for ~7h). They are fetched with the PandaScore list
 * endpoint, 50 teams per request, so 40 teams cost 1 request. */
export const KICKOFF_MAX_TEAMS=40;

/** Pure: teams with a game in the next 24h and NO roster observation ever
 * (`everObserved` lists the teams with at least one stored observation; a
 * team with a recent snapshot is observed by definition). Request order only. */
export function kickoffNeverObserved(input:{
  nextKickoff:ReadonlyMap<string,number>;lastSnapshotAt:ReadonlyMap<string,number>;
  everObserved:ReadonlySet<string>;now:number;
}):Set<string>{
  const out=new Set<string>();
  for(const [team,kick] of input.nextKickoff){
    if(kick-input.now>ROSTER_SOON_HORIZON_MS)continue;
    if(input.lastSnapshotAt.has(team)||input.everObserved.has(team))continue;
    out.add(team);
  }
  return out;
}

/** Kickoff roster freshness (owner review 2026-11-09): teams with a game in the
 * next 24h need a snapshot from the last 24h; the others keep the 5-day rule.
 * A team whose last attempt gave no valid roster (no matching team/players or
 * not 5-10 players) waits 12h before the next PandaScore request. */
export const ROSTER_FRESH_MS=5*86400_000;
export const ROSTER_FRESH_SOON_MS=24*3600_000;
export const ROSTER_SOON_HORIZON_MS=24*3600_000;
export const ROSTER_EMPTY_RETRY_MS=12*3600_000;

/** Pure: teams the kickoff job must NOT request now (fresh enough or cooling down). */
export function kickoffRosterSkip(input:{
  nextKickoff:ReadonlyMap<string,number>;lastSnapshotAt:ReadonlyMap<string,number>;
  lastEmptyAt:ReadonlyMap<string,number>;now:number;
}):Set<string>{
  const skip=new Set<string>();
  for(const [team,kick] of input.nextKickoff){
    const fresh=kick-input.now<=ROSTER_SOON_HORIZON_MS?ROSTER_FRESH_SOON_MS:ROSTER_FRESH_MS;
    const snap=input.lastSnapshotAt.get(team);
    const empty=input.lastEmptyAt.get(team);
    if(snap!==undefined&&input.now-snap<fresh)skip.add(team);
    else if(empty!==undefined&&input.now-empty<ROSTER_EMPTY_RETRY_MS)skip.add(team);
  }
  return skip;
}

/** Pure: an attempt that produced no valid roster and no provider failure (cool-down candidate). */
export function emptyRosterAttempt(r:{snapshot:boolean;failure:string|null;blocked:boolean;note:string|null;hadPlayers:boolean}):boolean{
  if(r.snapshot||r.failure||r.blocked)return false;
  return r.note==="no_matching_team_or_players"||r.hadPlayers;
}
