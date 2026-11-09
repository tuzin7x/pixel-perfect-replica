/**
 * Prospective shadow ledger (champion Elo vs challenger V5). Recording runs
 * inside `settleOfficialRecords` (T-24h .. kickoff), settlement inside
 * `settlePendingLedgers`. Both are idempotent: unique (match, version) +
 * ignoreDuplicates for inserts, fill-once outcome for settlement (DB trigger).
 * Never changes picks, odds, stakes or the production model.
 */
import {buildShadowForecasts,buildV6ShadowForecasts,buildV7ShadowForecasts,sha256Hex,shadowSettlementDecision,SHADOW_RECORD_WINDOW_MS,SHADOW_CHAMPION,SHADOW_CHALLENGER,SHADOW_V6,SHADOW_V7,SHADOW_V6_WINDOW_MS,SHADOW_CLOCK_MARGIN_MS,type ShadowForecastDraft} from "./engine/shadow-forecast";
import {V4_EMBARGO_MS} from "./engine/ai-v4-lab";
import {v7RosterEvents,type V7Evidence} from "./engine/v7-lab";
import {pendingLedgerPages} from "./pending-ledger-pages";
import {shadowVoidReason} from "./engine/void-audit";

type Db=any;
const HISTORY_COLS="id,scheduled_at,status,format,team1_id,team2_id,team1_score,team2_score,tournament_id,stage";
/** V6 also reads the event tier (pre-game listing data) through the FK embed. */
export const V6_COLS=HISTORY_COLS+",tournament:tournaments(tier)";
/** V7 yields between DB pages when its independent research budget expires. */
const V7_READ_BUDGET_MS=20_000;
const checkReadBudget=(deadline:number)=>{
  if(Date.now()>=deadline)throw new Error("Leitura prospectiva adiada por limite de tempo.");
};

/** Keep the MOST RECENT pre-cutoff series if history exceeds the read cap.
 * A previous ascending query took the oldest 20k games and silently ignored
 * all new results once the archive grew. The engine receives chronological
 * order after reversing the paged descending snapshot.
 *
 * Stable (scheduled_at, id) ordering prevents duplicated/skipped fixtures
 * at identical kickoff timestamps. The limits also bound worker memory.
 *
 * Keyset (cursor) pages since 2026-11-09 (performance review): each page
 * continues strictly after the last (scheduled_at, id) read, so the database
 * walks matches_status_scheduled_idx once instead of re-reading every earlier
 * row (OFFSET 19000 was 135 ms and 1.9k buffers for the 20th page; the cursor
 * page 1 ms and 62 buffers). Same rows, same order, same 20k cap.
 */
export async function finishedHistory(
  db:Db,before:string,maxRows=20_000,pageSize=1000,cols=HISTORY_COLS,deadline=Infinity,
):Promise<any[]>{
  if(!Number.isFinite(Date.parse(before))||!Number.isInteger(maxRows)||maxRows<1||
    !Number.isInteger(pageSize)||pageSize<1||pageSize>1000)
    throw new Error("Configuração inválida do histórico prospectivo.");
  const out:any[]=[];
  let cursor:{at:string;id:string}|null=null;
  while(out.length<maxRows){
    checkReadBudget(deadline);
    const take=Math.min(pageSize,maxRows-out.length);
    let q=db.from("matches").select(cols)
      .eq("status","finished").lt("scheduled_at",before);
    if(cursor)q=historyAfter(q,cursor);
    const {data,error}=await q
      .order("scheduled_at",{ascending:false}).order("id",{ascending:false})
      .limit(take);
    if(error)throw error;
    checkReadBudget(deadline);
    const page=(data??[]) as any[];
    if(!page.length)break;
    out.push(...page);
    // Supabase may enforce a row cap below the requested page size: the next
    // page simply continues after the last row actually returned.
    const last=page[page.length-1];
    if(typeof last?.scheduled_at!=="string"||typeof last?.id!=="string")
      throw new Error("Histórico prospectivo sem chave de ordenação.");
    cursor={at:last.scheduled_at,id:last.id};
  }
  return out.slice(0,maxRows).reverse();
}

/** Rows strictly after (at, id) in (scheduled_at DESC, id DESC) order. The
 * plain `lte` keeps the bound inside the index condition; the `or` handles
 * kickoff ties. Values are quoted because timestamps carry `.`/`:`. */
export function historyAfter(q:any,cursor:{at:string;id:string}){
  const at=JSON.stringify(cursor.at),id=JSON.stringify(cursor.id);
  return q.lte("scheduled_at",cursor.at)
    .or(`scheduled_at.lt.${at},and(scheduled_at.eq.${at},id.lt.${id})`);
}

export async function recordShadowForecasts(db:Db,now=Date.now()):Promise<{recorded:number;eligible:number}>{
  const {data:fixtures,error}=await db.from("matches").select(HISTORY_COLS)
    .eq("status","upcoming").not("team1_id","is",null).not("team2_id","is",null)
    .gt("scheduled_at",new Date(now+60_000).toISOString())
    .lte("scheduled_at",new Date(now+SHADOW_RECORD_WINDOW_MS).toISOString())
    .order("scheduled_at",{ascending:true}).limit(300);
  if(error)throw error;
  if(!fixtures?.length)return {recorded:0,eligible:0};
  const {data:existing,error:exErr}=await db.from("shadow_forecasts").select("match_id,model_version")
    .in("match_id",fixtures.map((m:any)=>m.id));
  if(exErr)throw exErr;
  const have=new Set((existing??[]).map((r:any)=>r.match_id+"|"+r.model_version));
  const todo=fixtures.filter((m:any)=>!have.has(m.id+"|"+SHADOW_CHAMPION)||!have.has(m.id+"|"+SHADOW_CHALLENGER));
  if(!todo.length)return {recorded:0,eligible:fixtures.length};
  // Query only evidence that existed before the stored data_cutoff_at.
  // The engine repeats the same check, independently of this DB filter.
  const history=await finishedHistory(db,new Date(now-V4_EMBARGO_MS).toISOString());
  const drafts=buildShadowForecasts(history,todo,now).filter(d=>!have.has(d.match_id+"|"+d.model_version));
  return {recorded:await insertDrafts(db,drafts),eligible:fixtures.length};
}

async function insertDrafts(db:Db,drafts:ShadowForecastDraft[]):Promise<number>{
  const rows=await Promise.all(drafts.map(async({hashInput,...d})=>({...d,feature_hash:await sha256Hex(hashInput)})));
  let recorded=0;
  for(let i=0;i<rows.length;i+=100){
    const {data,error:insErr}=await db.from("shadow_forecasts")
      .upsert(rows.slice(i,i+100),{onConflict:"match_id,model_version",ignoreDuplicates:true}).select("id");
    if(insErr)throw insErr;
    recorded+=(data??[]).length;
  }
  return recorded;
}

/** V6 challenger: kickoff in (now+1min, now+6h], one row per fixture, same
 * append-only table and trigger. History = results already finished in the DB
 * before the stored cutoff (the engine also drops series still within their
 * conservative duration). Never touches the Elo/V5 rows. */
export async function recordShadowV6Forecasts(db:Db,now=Date.now()):Promise<{recorded:number;eligible:number}>{
  const {data:fixtures,error}=await db.from("matches").select(V6_COLS)
    .eq("status","upcoming").not("team1_id","is",null).not("team2_id","is",null)
    .gt("scheduled_at",new Date(now+60_000).toISOString())
    .lte("scheduled_at",new Date(now+SHADOW_V6_WINDOW_MS).toISOString())
    .order("scheduled_at",{ascending:true}).limit(300);
  if(error)throw error;
  if(!fixtures?.length)return {recorded:0,eligible:0};
  const {data:existing,error:exErr}=await db.from("shadow_forecasts").select("match_id")
    .eq("model_version",SHADOW_V6).in("match_id",fixtures.map((m:any)=>m.id));
  if(exErr)throw exErr;
  const have=new Set((existing??[]).map((r:any)=>r.match_id));
  const todo=fixtures.filter((m:any)=>!have.has(m.id));
  if(!todo.length)return {recorded:0,eligible:fixtures.length};
  const history=await finishedHistory(db,new Date(now-SHADOW_CLOCK_MARGIN_MS).toISOString(),20_000,1000,V6_COLS);
  const drafts=buildV6ShadowForecasts(history,todo,now).filter(d=>!have.has(d.match_id));
  return {recorded:await insertDrafts(db,drafts),eligible:fixtures.length};
}

/** Service-side, bounded and paged evidence snapshot. Never requests provider
 * APIs or mutable player/roster tables. A cap/error fails this challenger rather
 * than silently treating truncated roster history as complete. */
export async function loadV7Evidence(db:Db,teamIds:readonly string[],cutoff:number,deadline=Infinity):Promise<V7Evidence>{
  if(!Number.isFinite(cutoff))throw new Error("Corte temporal V7 inválido.");
  const at=new Date(cutoff).toISOString();
  const archive:any[]=[],teams:any[]=[],observations:any[]=[];
  for(let from=0;;){
    checkReadBudget(deadline);
    const {data,error}=await db.from("valve_ranking_entries")
      .select("published_on,position,team_key,roster")
      .lte("published_on",at.slice(0,10)).lte("fetched_at",at)
      .order("published_on",{ascending:true}).order("position",{ascending:true}).range(from,from+999);
    if(error)throw error;
    checkReadBudget(deadline);
    if(!data?.length)break;
    archive.push(...data);
    from+=data.length;
    if(archive.length>=50_000)throw new Error("Arquivo Valve V7 excede o limite de leitura.");
  }
  const ids=[...new Set(teamIds)].sort();
  for(let i=0;i<ids.length;i+=200){
    const batch=ids.slice(i,i+200);
    for(let from=0;from<batch.length;){
      checkReadBudget(deadline);
      const {data:ts,error:te}=await db.from("teams").select("id,name").in("id",batch)
        .order("id",{ascending:true}).range(from,from+199);
      if(te)throw te;
      checkReadBudget(deadline);
      if(!ts?.length)break;
      teams.push(...ts);from+=ts.length;
    }
    for(let from=0;;){
      checkReadBudget(deadline);
      const {data,error}=await db.from("pandascore_roster_observations")
        .select("team_id,observed_at,player_ids,source_url")
        .in("team_id",batch).lte("observed_at",at)
        .order("observed_at",{ascending:true}).order("id",{ascending:true}).range(from,from+999);
      if(error)throw error;
      checkReadBudget(deadline);
      if(!data?.length)break;
      observations.push(...data.map((r:any)=>({teamId:r.team_id,observedAt:r.observed_at,
        playerIds:r.player_ids,sourceUrl:r.source_url})));
      from+=data.length;
      if(observations.length>=50_000)throw new Error("Observações PandaScore V7 excedem o limite de leitura.");
    }
  }
  return {archive,teams,observations};
}

/** Third challenger, immutable append-only snapshots; never writes production
 * picks, parameters or historical roster observations. T-24h, series Elo k24. */
export async function recordShadowV7Forecasts(db:Db,now=Date.now()):Promise<{recorded:number;eligible:number}>{
  const deadline=Date.now()+V7_READ_BUDGET_MS;
  const {data:fixtures,error}=await db.from("matches").select(HISTORY_COLS)
    .eq("status","upcoming").not("team1_id","is",null).not("team2_id","is",null)
    .gt("scheduled_at",new Date(now+60_000).toISOString())
    .lte("scheduled_at",new Date(now+SHADOW_RECORD_WINDOW_MS).toISOString())
    .order("scheduled_at",{ascending:true}).limit(300);
  if(error)throw error;
  if(!fixtures?.length)return {recorded:0,eligible:0};
  const {data:existing,error:exErr}=await db.from("shadow_forecasts").select("match_id")
    .eq("model_version",SHADOW_V7).in("match_id",fixtures.map((m:any)=>m.id));
  if(exErr)throw exErr;
  const have=new Set((existing??[]).map((r:any)=>r.match_id));
  const todo=fixtures.filter((m:any)=>!have.has(m.id));
  if(!todo.length)return {recorded:0,eligible:fixtures.length};
  const cutoff=now-SHADOW_CLOCK_MARGIN_MS;
  const history=await finishedHistory(db,new Date(cutoff-V4_EMBARGO_MS).toISOString(),20_000,1000,HISTORY_COLS,deadline);
  const ids=[...new Set<string>([...history,...todo].flatMap((m:any)=>[m.team1_id,m.team2_id]).filter(Boolean))];
  const events=v7RosterEvents(await loadV7Evidence(db,ids,cutoff,deadline)).filter(e=>e.at<=cutoff);
  checkReadBudget(deadline);
  const evidenceHash=await sha256Hex(JSON.stringify(events));
  const drafts=buildV7ShadowForecasts(history,todo,now,events,evidenceHash).filter(d=>!have.has(d.match_id));
  return {recorded:await insertDrafts(db,drafts),eligible:fixtures.length};
}

/** Idempotent: pending rows whose kickoff passed; outcome filled once. */
export async function settleShadowForecasts(db:Db):Promise<{settled:number;voided:number}>{
  let settled=0,voided=0;
  const cutoff=new Date().toISOString();
  for await(const open of pendingLedgerPages<any>(()=>db.from("shadow_forecasts")
    .select("id,match_id,team1_id,team2_id,scheduled_at,created_at")
    .eq("outcome","pending").lt("scheduled_at",cutoff),"scheduled_at",cutoff,300)){
    const {data:matches,error}=await db.from("matches")
      .select("id,status,format,scheduled_at,team1_id,team2_id,team1_score,team2_score")
      .in("id",[...new Set(open.map((o:any)=>o.match_id))]);
    if(error)throw error;
    const byId=new Map<string,any>((matches??[]).map((m:any)=>[m.id,m]));
    for(const o of open){
      const m=byId.get(o.match_id);
      if(!m)continue;
      const d=shadowSettlementDecision(o,m);
      if(d.action==="wait")continue;
      // Void audit: the kickoff/status seen right now go into settle_reason (fill-once, trigger-allowed).
      const patch=d.action==="void"?{outcome:"void",settle_reason:shadowVoidReason(d.reason,m)}:
        {outcome:"settled",winner_team_id:d.winnerTeamId,team1_won:d.team1Won,settle_reason:"official_result"};
      // eq outcome=pending: a concurrent run that already settled makes this a no-op.
      const {data,error:upErr}=await db.from("shadow_forecasts").update(patch)
        .eq("id",o.id).eq("outcome","pending").select("id");
      if(upErr)throw upErr;
      if((data??[]).length){if(d.action==="void")voided++;else settled++;}
    }
  }
  return {settled,voided};
}

/** Map-model challenger (research): T-24h window, Liquipedia map results with
 * a 24h embargo, team identity via team_aliases. Same append-only table. */
export async function recordShadowMapForecasts(db:Db,now=Date.now()):Promise<{recorded:number;eligible:number}>{
  const {mapShadowForecasts,SHADOW_MAP,MAP_SHADOW_EMBARGO_MS,MAP_MODEL_PARAMS}=await import("./engine/map-model");
  const {loadLiquipediaKeyOf}=await import("./team-identity.server");
  const {teamKey}=await import("./team-key");
  const {data:fixtures,error}=await db.from("matches")
    .select("id,status,scheduled_at,format,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)")
    .eq("status","upcoming").not("team1_id","is",null).not("team2_id","is",null)
    .gt("scheduled_at",new Date(now+60_000).toISOString())
    .lte("scheduled_at",new Date(now+SHADOW_RECORD_WINDOW_MS).toISOString())
    .order("scheduled_at",{ascending:true}).limit(300);
  if(error)throw error;
  const valid=(fixtures??[]).filter((m:any)=>m.team1?.name&&m.team2?.name&&["BO1","BO3","BO5"].includes(String(m.format??"").toUpperCase()));
  if(!valid.length)return {recorded:0,eligible:0};
  const {data:existing,error:exErr}=await db.from("shadow_forecasts").select("match_id").eq("model_version",SHADOW_MAP).in("match_id",valid.map((m:any)=>m.id));
  if(exErr)throw exErr;
  const have=new Set((existing??[]).map((r:any)=>r.match_id));
  const todo=valid.filter((m:any)=>!have.has(m.id));
  if(!todo.length)return {recorded:0,eligible:valid.length};
  const keyOf=await loadLiquipediaKeyOf(db);
  const cutoff=now-MAP_SHADOW_EMBARGO_MS;
  const rows:any[]=[];
  for(let from=0;from<40_000;from+=1000){
    const {data,error:e}=await db.from("liquipedia_map_results").select("played_at,team1_name,team2_name,map_name,score1,score2")
      .gte("played_at",new Date(now-400*86400_000).toISOString()).lt("played_at",new Date(cutoff).toISOString()).order("id").range(from,from+999);
    if(e)throw e;
    rows.push(...(data??[]));
    if(!data||data.length<1000)break;
  }
  const games=rows.map((r:any)=>({at:Date.parse(r.played_at),a:keyOf(r.team1_name),b:keyOf(r.team2_name),map:r.map_name,aWon:r.score1>r.score2}));
  const targets=todo.map((m:any)=>({id:m.id,at:Date.parse(m.scheduled_at),format:String(m.format).toUpperCase() as "BO1"|"BO3"|"BO5",
    keyA:teamKey(m.team1.name),keyB:teamKey(m.team2.name)}));
  const out=mapShadowForecasts(games,targets,now);
  const byId=new Map<string,any>(todo.map((m:any)=>[m.id,m]));
  const drafts:ShadowForecastDraft[]=out.map(r=>{
    const m=byId.get(r.id);const format=String(m.format).toUpperCase() as any;
    return {match_id:m.id,team1_id:m.team1_id,team2_id:m.team2_id,format,scheduled_at:m.scheduled_at,
      data_cutoff_at:new Date(cutoff).toISOString(),model_version:SHADOW_MAP,model_role:"challenger" as const,
      team1_prob:r.p,chosen_team_id:r.p>0.5?m.team1_id:r.p<0.5?m.team2_id:null,
      hashInput:`${SHADOW_MAP}|${m.id}|${m.team1_id}|${m.team2_id}|${format}|${m.scheduled_at}|${cutoff}|${games.length}|${r.mapsA}|${r.mapsB}|${r.p}`,
      coverage:{mapsTeam1:r.mapsA,mapsTeam2:r.mapsB},
      inputs:{source:"liquipedia_map_results",embargoHours:24,recordWindowHours:24,params:MAP_MODEL_PARAMS,mapPool:r.pool,historyMaps:games.length,oddsUsed:false}};
  });
  return {recorded:await insertDrafts(db,drafts),eligible:valid.length};
}

/** Map-model v2 challenger (round margin + data pool), same gates as map-v1.
 * Inputs keep the full score distribution and per-map probabilities, which
 * the match page shows as research (never a pick). */
export async function recordShadowMapV2Forecasts(db:Db,now=Date.now()):Promise<{recorded:number;eligible:number}>{
  const {mapV2ShadowForecasts,SHADOW_MAP_V2,MAP_V2_EMBARGO_MS,MAP_MODEL_V2_PARAMS}=await import("./engine/map-model-v2");
  const {loadLiquipediaKeyOf}=await import("./team-identity.server");
  const {teamKey}=await import("./team-key");
  const {data:fixtures,error}=await db.from("matches")
    .select("id,status,scheduled_at,format,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)")
    .eq("status","upcoming").not("team1_id","is",null).not("team2_id","is",null)
    .gt("scheduled_at",new Date(now+60_000).toISOString())
    .lte("scheduled_at",new Date(now+SHADOW_RECORD_WINDOW_MS).toISOString())
    .order("scheduled_at",{ascending:true}).limit(300);
  if(error)throw error;
  const valid=(fixtures??[]).filter((m:any)=>m.team1?.name&&m.team2?.name&&["BO1","BO3","BO5"].includes(String(m.format??"").toUpperCase()));
  if(!valid.length)return {recorded:0,eligible:0};
  const {data:existing,error:exErr}=await db.from("shadow_forecasts").select("match_id").eq("model_version",SHADOW_MAP_V2).in("match_id",valid.map((m:any)=>m.id));
  if(exErr)throw exErr;
  const have=new Set((existing??[]).map((r:any)=>r.match_id));
  const todo=valid.filter((m:any)=>!have.has(m.id));
  if(!todo.length)return {recorded:0,eligible:valid.length};
  const keyOf=await loadLiquipediaKeyOf(db);
  const cutoff=now-MAP_V2_EMBARGO_MS;
  const rows:any[]=[];
  for(let from=0;from<40_000;from+=1000){
    const {data,error:e}=await db.from("liquipedia_map_results").select("played_at,team1_name,team2_name,map_name,score1,score2")
      .gte("played_at",new Date(now-400*86400_000).toISOString()).lt("played_at",new Date(cutoff).toISOString()).order("id").range(from,from+999);
    if(e)throw e;
    rows.push(...(data??[]));
    if(!data||data.length<1000)break;
  }
  const games=rows.filter((r:any)=>r.score1!=null&&r.score2!=null&&r.score1!==r.score2)
    .map((r:any)=>({at:Date.parse(r.played_at),a:keyOf(r.team1_name),b:keyOf(r.team2_name),map:r.map_name,aWon:r.score1>r.score2,roundsA:r.score1,roundsB:r.score2}));
  const targets=todo.map((m:any)=>({id:m.id,at:Date.parse(m.scheduled_at),format:String(m.format).toUpperCase() as "BO1"|"BO3"|"BO5",
    keyA:teamKey(m.team1.name),keyB:teamKey(m.team2.name)}));
  const out=mapV2ShadowForecasts(games,targets,now);
  const byId=new Map<string,any>(todo.map((m:any)=>[m.id,m]));
  const drafts:ShadowForecastDraft[]=out.map(r=>{
    const m=byId.get(r.id);const format=String(m.format).toUpperCase() as any;
    return {match_id:m.id,team1_id:m.team1_id,team2_id:m.team2_id,format,scheduled_at:m.scheduled_at,
      data_cutoff_at:new Date(cutoff).toISOString(),model_version:SHADOW_MAP_V2,model_role:"challenger" as const,
      team1_prob:r.p,chosen_team_id:r.p>0.5?m.team1_id:r.p<0.5?m.team2_id:null,
      hashInput:`${SHADOW_MAP_V2}|${m.id}|${m.team1_id}|${m.team2_id}|${format}|${m.scheduled_at}|${cutoff}|${games.length}|${r.mapsA}|${r.mapsB}|${r.p}`,
      coverage:{mapsTeam1:r.mapsA,mapsTeam2:r.mapsB},
      inputs:{source:"liquipedia_map_results",embargoHours:24,recordWindowHours:24,params:MAP_MODEL_V2_PARAMS,pool:r.pool,
        mapProbs:r.mapProbs,scores:r.scores,historyMaps:games.length,oddsUsed:false}};
  });
  return {recorded:await insertDrafts(db,drafts),eligible:valid.length};
}

/** Glicko + calibrated-ensemble challengers (docs/research/series-lab.md):
 * T-24h, one row per fixture and version, history already finished before the
 * cutoff (the engine also applies conservative result durations). */
export async function recordShadowSeriesLabForecasts(db:Db,now=Date.now()):Promise<{recorded:number;eligible:number}>{
  const {buildSeriesLabForecasts,SHADOW_GLICKO,SHADOW_ENSEMBLE}=await import("./engine/series-lab");
  const {data:fixtures,error}=await db.from("matches").select(V6_COLS)
    .eq("status","upcoming").not("team1_id","is",null).not("team2_id","is",null)
    .gt("scheduled_at",new Date(now+60_000).toISOString())
    .lte("scheduled_at",new Date(now+SHADOW_RECORD_WINDOW_MS).toISOString())
    .order("scheduled_at",{ascending:true}).limit(300);
  if(error)throw error;
  const valid=(fixtures??[]).filter((m:any)=>["BO1","BO3","BO5"].includes(String(m.format??"").toUpperCase()));
  if(!valid.length)return {recorded:0,eligible:0};
  const {data:existing,error:exErr}=await db.from("shadow_forecasts").select("match_id,model_version")
    .in("model_version",[SHADOW_GLICKO,SHADOW_ENSEMBLE]).in("match_id",valid.map((m:any)=>m.id));
  if(exErr)throw exErr;
  const have=new Set((existing??[]).map((r:any)=>r.match_id+"|"+r.model_version));
  const todo=valid.filter((m:any)=>!have.has(m.id+"|"+SHADOW_GLICKO)||!have.has(m.id+"|"+SHADOW_ENSEMBLE));
  if(!todo.length)return {recorded:0,eligible:valid.length};
  const cutoff=now-SHADOW_CLOCK_MARGIN_MS;
  const history=await finishedHistory(db,new Date(cutoff).toISOString(),20_000,1000,V6_COLS);
  const out=buildSeriesLabForecasts(history,todo,cutoff);
  const byId=new Map<string,any>(todo.map((m:any)=>[m.id,m]));
  const drafts:ShadowForecastDraft[]=[];
  for(const r of out){
    const m=byId.get(r.id);const format=String(m.format).toUpperCase() as any;
    for(const [version,p] of [[SHADOW_GLICKO,r.glicko],[SHADOW_ENSEMBLE,r.ensemble]] as const){
      if(have.has(m.id+"|"+version))continue;
      drafts.push({match_id:m.id,team1_id:m.team1_id,team2_id:m.team2_id,format,scheduled_at:m.scheduled_at,
        data_cutoff_at:new Date(cutoff).toISOString(),model_version:version,model_role:"challenger" as const,
        team1_prob:p,chosen_team_id:p>0.5?m.team1_id:p<0.5?m.team2_id:null,
        hashInput:`${version}|${m.id}|${m.team1_id}|${m.team2_id}|${format}|${m.scheduled_at}|${cutoff}|${history.length}|${p}`,
        coverage:{historySeries:history.length,trainRows:r.trainRows,rdTeam1:r.rdA,rdTeam2:r.rdB},
        inputs:{features:r.features,resultDurationsHours:{BO1:2,BO3:5,BO5:8},oddsUsed:false}});
    }
  }
  return {recorded:await insertDrafts(db,drafts),eligible:valid.length};
}
