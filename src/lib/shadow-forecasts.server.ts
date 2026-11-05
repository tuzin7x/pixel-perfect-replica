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
 */
export async function finishedHistory(
  db:Db,before:string,maxRows=20_000,pageSize=1000,cols=HISTORY_COLS,deadline=Infinity,
):Promise<any[]>{
  if(!Number.isFinite(Date.parse(before))||!Number.isInteger(maxRows)||maxRows<1||
    !Number.isInteger(pageSize)||pageSize<1||pageSize>1000)
    throw new Error("Configuração inválida do histórico prospectivo.");
  const out:any[]=[];
  for(let from=0;from<maxRows;){
    checkReadBudget(deadline);
    const take=Math.min(pageSize,maxRows-from);
    const {data,error}=await db.from("matches").select(cols)
      .eq("status","finished").lt("scheduled_at",before)
      .order("scheduled_at",{ascending:false}).order("id",{ascending:false})
      .range(from,from+take-1);
    if(error)throw error;
    checkReadBudget(deadline);
    out.push(...(data??[]));
    if(!data?.length)break;
    // Supabase may enforce a row cap below the requested page size.
    from+=data.length;
  }
  return out.reverse();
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
      const patch=d.action==="void"?{outcome:"void",settle_reason:d.reason}:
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
