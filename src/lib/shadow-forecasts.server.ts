/**
 * Prospective shadow ledger (champion Elo vs challenger V5). Recording runs
 * inside `settleOfficialRecords` (T-24h .. kickoff), settlement inside
 * `settlePendingLedgers`. Both are idempotent: unique (match, version) +
 * ignoreDuplicates for inserts, fill-once outcome for settlement (DB trigger).
 * Never changes picks, odds, stakes or the production model.
 */
import {buildShadowForecasts,buildV6ShadowForecasts,sha256Hex,shadowSettlementDecision,SHADOW_RECORD_WINDOW_MS,SHADOW_CHAMPION,SHADOW_CHALLENGER,SHADOW_V6,SHADOW_V6_WINDOW_MS,SHADOW_CLOCK_MARGIN_MS,type ShadowForecastDraft} from "./engine/shadow-forecast";
import {V4_EMBARGO_MS} from "./engine/ai-v4-lab";
import {pendingLedgerPages} from "./pending-ledger-pages";

type Db=any;
const HISTORY_COLS="id,scheduled_at,status,format,team1_id,team2_id,team1_score,team2_score,tournament_id,stage";
/** V6 also reads the event tier (pre-game listing data) through the FK embed. */
const V6_COLS=HISTORY_COLS+",tournament:tournaments(tier)";

/** Keep the MOST RECENT pre-cutoff series if history exceeds the read cap.
 * A previous ascending query took the oldest 20k games and silently ignored
 * all new results once the archive grew. The engine receives chronological
 * order after reversing the paged descending snapshot.
 *
 * Stable (scheduled_at, id) ordering prevents duplicated/skipped fixtures
 * at identical kickoff timestamps. The limits also bound worker memory.
 */
export async function finishedHistory(
  db:Db,before:string,maxRows=20_000,pageSize=1000,cols=HISTORY_COLS,
):Promise<any[]>{
  if(!Number.isFinite(Date.parse(before))||!Number.isInteger(maxRows)||maxRows<1||
    !Number.isInteger(pageSize)||pageSize<1||pageSize>1000)
    throw new Error("Configuração inválida do histórico prospectivo.");
  const out:any[]=[];
  for(let from=0;from<maxRows;from+=pageSize){
    const take=Math.min(pageSize,maxRows-from);
    const {data,error}=await db.from("matches").select(cols)
      .eq("status","finished").lt("scheduled_at",before)
      .order("scheduled_at",{ascending:false}).order("id",{ascending:false})
      .range(from,from+take-1);
    if(error)throw error;
    out.push(...(data??[]));
    if(!data||data.length<take)break;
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
