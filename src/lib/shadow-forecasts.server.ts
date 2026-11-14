/**
 * Prospective shadow ledger (champion Elo vs challenger V5). Recording runs
 * inside `settleOfficialRecords` (T-24h .. kickoff), settlement inside
 * `settlePendingLedgers`. Both are idempotent: unique (match, version) +
 * ignoreDuplicates for inserts, fill-once outcome for settlement (DB trigger).
 * Never changes picks, odds, stakes or the production model.
 */
import {forecastableStatus} from "./engine/reschedule";
import {buildShadowForecasts,buildV6ShadowForecasts,buildV7ShadowForecasts,sha256Hex,shadowEligible,shadowSettlementDecision,SHADOW_RECORD_WINDOW_MS,SHADOW_CHAMPION,SHADOW_CHALLENGER,SHADOW_V6,SHADOW_V6_Q2,SHADOW_V7,SHADOW_V6_WINDOW_MS,SHADOW_CLOCK_MARGIN_MS,type ShadowForecastDraft} from "./engine/shadow-forecast";
import {V4_EMBARGO_MS} from "./engine/ai-v4-lab";
import {v7RosterEvents,type V7Evidence} from "./engine/v7-lab";
import {pendingLedgerPages} from "./pending-ledger-pages";
import {pageByKickoff} from "./kickoff-pages";
import {pageById} from "./id-pages";

type Db=any;
/** Statuses the recorders read; a `postponed` row is kept only as a CONFIRMED reschedule
 * (`forecastableStatus`, engine/reschedule.ts; audit F07/Z0, 2026-11-14). */
const FORECASTABLE_STATUSES=["upcoming","postponed"];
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
  // Keyset pages (cursor on scheduled_at, id): same rows and order as the old
  // offset loop, but each page reads only its own rows (perf review 2026-11-09).
  const out=await pageByKickoff(()=>db.from("matches").select(cols)
    .eq("status","finished").lt("scheduled_at",before),
    {ascending:false,max:maxRows,pageSize,check:()=>checkReadBudget(deadline)});
  return out.reverse();
}

/** Extra rows of the shared base read, so V7 (cutoff 24h earlier) can be cut
 * from it exactly: ~50-100 series finish per day, far below 2 000. */
export const HISTORY_SHARE_SLACK=2_000;

/** Pure: rows of a shared ascending base read (the most recent `baseMax` rows
 * before some instant >= `before`) that equal `finishedHistory(before, max)`.
 * Null when the base was capped and cannot prove it holds `max` rows. */
export function sliceHistory(base:readonly any[],baseMax:number,before:string,max:number,stripTournament:boolean):any[]|null{
  const b=Date.parse(before);
  if(!Number.isFinite(b))return null;
  const rows=base.filter(r=>Date.parse(r.scheduled_at)<b);
  if(base.length>=baseMax&&rows.length<max)return null;
  const out=rows.length>max?rows.slice(rows.length-max):rows;
  return stripTournament?out.map(({tournament:_t,...rest})=>rest):out;
}

/**
 * Reads shared by the shadow steps of ONE research run (DB incident
 * 2026-11-09): V6, V7 and the series lab read the finished history once (was
 * 3 x 20 pages), map-v1 and map-v2 read the Liquipedia window once (was 2 x).
 * Every step still receives exactly the rows its own query returned; `now` is
 * the run's clock, fixed for every step. Never shared across runs.
 */
export type ShadowRunContext={
  now:number;
  history:(before:string,cols:string,max:number,deadline?:number)=>Promise<any[]>;
  mapRows:(from:string,before:string)=>Promise<any[]>;
};
export function shadowRunContext(db:Db,now=Date.now()):ShadowRunContext{
  const baseBefore=new Date(now-SHADOW_CLOCK_MARGIN_MS).toISOString();
  const baseMax=20_000+HISTORY_SHARE_SLACK;
  let base:Promise<any[]>|null=null;
  const maps=new Map<string,Promise<any[]>>();
  return {now,
    async history(before,cols,max,deadline=Infinity){
      const shareable=(cols===V6_COLS||cols===HISTORY_COLS)&&max<=20_000&&
        Date.parse(before)<=Date.parse(baseBefore);
      if(shareable){
        if(!base){
          const p=finishedHistory(db,baseBefore,baseMax,1000,V6_COLS,deadline);
          base=p;p.catch(()=>{if(base===p)base=null;});
        }
        const rows=sliceHistory(await base,baseMax,before,max,cols===HISTORY_COLS);
        if(rows)return rows;
      }
      return finishedHistory(db,before,max,1000,cols,deadline);
    },
    mapRows(from,before){
      const key=from+"|"+before;
      let p=maps.get(key);
      if(!p){
        const q=liquipediaMapRows(db,from,before);
        p=q;
        maps.set(key,q);
        q.catch(()=>{if(maps.get(key)===q)maps.delete(key);});
      }
      return p;
    },
  };
}

/** Liquipedia map results in [from, before), ordered by id: the same rows and
 * order as the old OFFSET loop (`.order("id").range(...)`, cap 40 000). */
async function liquipediaMapRows(db:Db,from:string,before:string):Promise<any[]>{
  return pageById(()=>db.from("liquipedia_map_results").select("id,played_at,team1_name,team2_name,map_name,score1,score2")
    .gte("played_at",from).lt("played_at",before),{max:40_000});
}

export async function recordShadowForecasts(db:Db,now=Date.now()):Promise<{recorded:number;eligible:number;refused?:number;refusedByReason?:Record<string,number>}>{
  const {data:fixtures,error}=await db.from("matches").select(HISTORY_COLS+",fetched_at")
    .in("status",FORECASTABLE_STATUSES).not("team1_id","is",null).not("team2_id","is",null)
    .gt("scheduled_at",new Date(now+60_000).toISOString())
    .lte("scheduled_at",new Date(now+SHADOW_RECORD_WINDOW_MS).toISOString())
    .order("scheduled_at",{ascending:true}).limit(300);
  if(error)throw error;
  if(!fixtures?.length)return {recorded:0,eligible:0};
  const {data:existing,error:exErr}=await db.from("shadow_forecasts").select("match_id,model_version")
    .in("match_id",fixtures.map((m:any)=>m.id));
  if(exErr)throw exErr;
  const have=new Set((existing??[]).map((r:any)=>r.match_id+"|"+r.model_version));
  // Same eligibility the builder applies (format, distinct teams, window), checked
  // BEFORE the 20-page history read: an ineligible fixture (e.g. BO2) never gets a
  // row, so it used to trigger that read on every run (perf incident 2026-11-09).
  // The builder still receives the full pending list (identical drafts and hashes).
  const todo=fixtures.filter((m:any)=>!have.has(m.id+"|"+SHADOW_CHAMPION)||!have.has(m.id+"|"+SHADOW_CHALLENGER));
  if(!todo.some((m:any)=>shadowEligible(m,now)))return {recorded:0,eligible:fixtures.length};
  // Query only evidence that existed before the stored data_cutoff_at.
  // The engine repeats the same check, independently of this DB filter.
  const history=await finishedHistory(db,new Date(now-V4_EMBARGO_MS).toISOString());
  const drafts=buildShadowForecasts(history,todo,now).filter(d=>!have.has(d.match_id+"|"+d.model_version));
  return {...await insertDrafts(db,drafts),eligible:fixtures.length};
}

/** A row-level refusal by `guard_shadow_forecast` (check_violation, message `shadow_*`). */
export function shadowGuardRefusal(e:unknown):string|null{
  const err=e as {code?:unknown;message?:unknown}|null;
  const msg=String(err?.message??"");
  const code=/shadow_[a-z_]+/.exec(msg)?.[0]??null;
  return code&&(err?.code==="23514"||msg.startsWith(code))?code:null;
}

/** Batches of 100; when the guard refuses ONE row (e.g. a confirmed reschedule while migration 0177 is
 * not applied yet), the batch is retried row by row so the other fixtures are still recorded, and every
 * refusal is counted by reason, never silent (R22, audit 2026-11-14). Any other error still throws. */
export async function insertDrafts(db:Db,drafts:ShadowForecastDraft[]):Promise<{recorded:number;refused?:number;refusedByReason?:Record<string,number>}>{
  const rows=await Promise.all(drafts.map(async({hashInput,...d})=>({...d,feature_hash:await sha256Hex(hashInput)})));
  let recorded=0,refused=0;
  const refusedByReason:Record<string,number>={};
  const put=(batch:typeof rows)=>db.from("shadow_forecasts")
    .upsert(batch,{onConflict:"match_id,model_version",ignoreDuplicates:true}).select("id");
  for(let i=0;i<rows.length;i+=100){
    const batch=rows.slice(i,i+100);
    const {data,error:insErr}=await put(batch);
    if(!insErr){recorded+=(data??[]).length;continue;}
    if(!shadowGuardRefusal(insErr))throw insErr;
    for(const row of batch){
      const one=await put([row]);
      const why=one.error?shadowGuardRefusal(one.error):null;
      if(one.error&&!why)throw one.error;
      if(why){refused++;refusedByReason[why]=(refusedByReason[why]??0)+1;console.warn("shadow_forecasts recusou",row.model_version,row.match_id,why);continue;}
      recorded+=(one.data??[]).length;
    }
  }
  return refused?{recorded,refused,refusedByReason}:{recorded};
}

/** Log output of a shadow recorder step (review of audit Z0/Z1, 2026-11-14): the count, and every guard
 * refusal as an issue, so the job turns "partial" (R22: a refusal is never silent). The callers used to
 * keep only `recorded`, which logged a refused tier-S fixture as a plain "0", like "nothing to do". */
export function shadowStepOutput(r:{recorded:number;refused?:number;refusedByReason?:Record<string,number>}):{text:string;issues:string[]}{
  const by=r.refusedByReason??{};
  const keys=Object.keys(by).sort();
  const text=String(r.recorded)+(keys.length?" recusas: "+keys.map(k=>k+"="+by[k]).join(", "):r.refused?" recusas: "+r.refused:"");
  const issues=keys.length?keys.map(k=>"recusa do gatilho guard_shadow_forecast "+k+" x"+by[k])
    :r.refused?["recusa do gatilho guard_shadow_forecast x"+r.refused]:[];
  return {text,issues};
}

/** V6 challenger: kickoff in (now+1min, now+6h], one row per fixture, same
 * append-only table and trigger. History = results already finished in the DB
 * before the stored cutoff (the engine also drops series still within their
 * conservative duration). Never touches the Elo/V5 rows. */
export async function recordShadowV6Forecasts(db:Db,now=Date.now(),ctx?:ShadowRunContext):Promise<{recorded:number;eligible:number;refused?:number;refusedByReason?:Record<string,number>}>{
  const {data:fixtures,error}=await db.from("matches").select(V6_COLS+",fetched_at")
    .in("status",FORECASTABLE_STATUSES).not("team1_id","is",null).not("team2_id","is",null)
    .gt("scheduled_at",new Date(now+60_000).toISOString())
    .lte("scheduled_at",new Date(now+SHADOW_V6_WINDOW_MS).toISOString())
    .order("scheduled_at",{ascending:true}).limit(300);
  if(error)throw error;
  if(!fixtures?.length)return {recorded:0,eligible:0};
  const {data:existing,error:exErr}=await db.from("shadow_forecasts").select("match_id,model_version")
    .in("model_version",[SHADOW_V6,SHADOW_V6_Q2]).in("match_id",fixtures.map((m:any)=>m.id));
  if(exErr)throw exErr;
  const have=new Set((existing??[]).map((r:any)=>r.match_id+"|"+r.model_version));
  const todo=fixtures.filter((m:any)=>!have.has(m.id+"|"+SHADOW_V6)||!have.has(m.id+"|"+SHADOW_V6_Q2));
  // Skip the history read when no pending fixture is eligible (the builder's own rule).
  if(!todo.some((m:any)=>shadowEligible(m,now,SHADOW_V6_WINDOW_MS)))return {recorded:0,eligible:fixtures.length};
  const before=new Date(now-SHADOW_CLOCK_MARGIN_MS).toISOString();
  const history=ctx?await ctx.history(before,V6_COLS,20_000):await finishedHistory(db,before,20_000,1000,V6_COLS);
  const drafts=buildV6ShadowForecasts(history,todo,now).filter(d=>!have.has(d.match_id+"|"+d.model_version));
  return {...await insertDrafts(db,drafts),eligible:fixtures.length};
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
export async function recordShadowV7Forecasts(db:Db,now=Date.now(),ctx?:ShadowRunContext):Promise<{recorded:number;eligible:number;refused?:number;refusedByReason?:Record<string,number>}>{
  const deadline=Date.now()+V7_READ_BUDGET_MS;
  const {data:fixtures,error}=await db.from("matches").select(HISTORY_COLS+",fetched_at")
    .in("status",FORECASTABLE_STATUSES).not("team1_id","is",null).not("team2_id","is",null)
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
  // Skip the reads when no pending fixture is eligible; the evidence ids below
  // still come from every pending fixture, as before (same evidence hash).
  if(!todo.some((m:any)=>shadowEligible(m,now)))return {recorded:0,eligible:fixtures.length};
  const cutoff=now-SHADOW_CLOCK_MARGIN_MS;
  const before=new Date(cutoff-V4_EMBARGO_MS).toISOString();
  const history=ctx?await ctx.history(before,HISTORY_COLS,20_000,deadline):await finishedHistory(db,before,20_000,1000,HISTORY_COLS,deadline);
  const ids=[...new Set<string>([...history,...todo].flatMap((m:any)=>[m.team1_id,m.team2_id]).filter(Boolean))];
  const events=v7RosterEvents(await loadV7Evidence(db,ids,cutoff,deadline)).filter(e=>e.at<=cutoff);
  checkReadBudget(deadline);
  const evidenceHash=await sha256Hex(JSON.stringify(events));
  const drafts=buildV7ShadowForecasts(history,todo,now,events,evidenceHash).filter(d=>!have.has(d.match_id));
  return {...await insertDrafts(db,drafts),eligible:fixtures.length};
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

/** Map-model challenger (research): T-24h window, Liquipedia map results with
 * a 24h embargo, team identity via team_aliases. Same append-only table. */
export async function recordShadowMapForecasts(db:Db,now=Date.now(),ctx?:ShadowRunContext):Promise<{recorded:number;eligible:number;refused?:number;refusedByReason?:Record<string,number>}>{
  const {mapShadowForecasts,SHADOW_MAP,MAP_SHADOW_EMBARGO_MS,MAP_MODEL_PARAMS}=await import("./engine/map-model");
  const {loadLiquipediaKeyOf}=await import("./team-identity.server");
  const {teamKey}=await import("./team-key");
  const {data:fixtures,error}=await db.from("matches")
    .select("id,status,scheduled_at,fetched_at,format,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)")
    .in("status",FORECASTABLE_STATUSES).not("team1_id","is",null).not("team2_id","is",null)
    .gt("scheduled_at",new Date(now+60_000).toISOString())
    .lte("scheduled_at",new Date(now+SHADOW_RECORD_WINDOW_MS).toISOString())
    .order("scheduled_at",{ascending:true}).limit(300);
  if(error)throw error;
  const valid=(fixtures??[]).filter((m:any)=>forecastableStatus(m,now)&&m.team1?.name&&m.team2?.name&&["BO1","BO3","BO5"].includes(String(m.format??"").toUpperCase()));
  if(!valid.length)return {recorded:0,eligible:0};
  const {data:existing,error:exErr}=await db.from("shadow_forecasts").select("match_id").eq("model_version",SHADOW_MAP).in("match_id",valid.map((m:any)=>m.id));
  if(exErr)throw exErr;
  const have=new Set((existing??[]).map((r:any)=>r.match_id));
  const todo=valid.filter((m:any)=>!have.has(m.id));
  if(!todo.length)return {recorded:0,eligible:valid.length};
  const keyOf=await loadLiquipediaKeyOf(db);
  const cutoff=now-MAP_SHADOW_EMBARGO_MS;
  const from=new Date(now-400*86400_000).toISOString(),before=new Date(cutoff).toISOString();
  const rows=ctx?await ctx.mapRows(from,before):await liquipediaMapRows(db,from,before);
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
  return {...await insertDrafts(db,drafts),eligible:valid.length};
}

/** Map-model v2 challenger (round margin + data pool), same gates as map-v1.
 * Inputs keep the full score distribution and per-map probabilities, which
 * the match page shows as research (never a pick). */
export async function recordShadowMapV2Forecasts(db:Db,now=Date.now(),ctx?:ShadowRunContext):Promise<{recorded:number;eligible:number;refused?:number;refusedByReason?:Record<string,number>}>{
  const {mapV2ShadowForecasts,SHADOW_MAP_V2,MAP_V2_EMBARGO_MS,MAP_MODEL_V2_PARAMS}=await import("./engine/map-model-v2");
  const {loadLiquipediaKeyOf}=await import("./team-identity.server");
  const {teamKey}=await import("./team-key");
  const {data:fixtures,error}=await db.from("matches")
    .select("id,status,scheduled_at,fetched_at,format,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)")
    .in("status",FORECASTABLE_STATUSES).not("team1_id","is",null).not("team2_id","is",null)
    .gt("scheduled_at",new Date(now+60_000).toISOString())
    .lte("scheduled_at",new Date(now+SHADOW_RECORD_WINDOW_MS).toISOString())
    .order("scheduled_at",{ascending:true}).limit(300);
  if(error)throw error;
  const valid=(fixtures??[]).filter((m:any)=>forecastableStatus(m,now)&&m.team1?.name&&m.team2?.name&&["BO1","BO3","BO5"].includes(String(m.format??"").toUpperCase()));
  if(!valid.length)return {recorded:0,eligible:0};
  const {data:existing,error:exErr}=await db.from("shadow_forecasts").select("match_id").eq("model_version",SHADOW_MAP_V2).in("match_id",valid.map((m:any)=>m.id));
  if(exErr)throw exErr;
  const have=new Set((existing??[]).map((r:any)=>r.match_id));
  const todo=valid.filter((m:any)=>!have.has(m.id));
  if(!todo.length)return {recorded:0,eligible:valid.length};
  const keyOf=await loadLiquipediaKeyOf(db);
  const cutoff=now-MAP_V2_EMBARGO_MS;
  const from=new Date(now-400*86400_000).toISOString(),before=new Date(cutoff).toISOString();
  const rows=ctx?await ctx.mapRows(from,before):await liquipediaMapRows(db,from,before);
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
  return {...await insertDrafts(db,drafts),eligible:valid.length};
}

/** Glicko + calibrated-ensemble challengers (docs/research/series-lab.md):
 * T-24h, one row per fixture and version, history already finished before the
 * cutoff (the engine also applies conservative result durations). */
export async function recordShadowSeriesLabForecasts(db:Db,now=Date.now(),ctx?:ShadowRunContext):Promise<{recorded:number;eligible:number;refused?:number;refusedByReason?:Record<string,number>}>{
  const {buildSeriesLabForecasts,SHADOW_GLICKO,SHADOW_ENSEMBLE,SHADOW_ENSEMBLE_V2}=await import("./engine/series-lab");
  const {data:fixtures,error}=await db.from("matches").select(V6_COLS+",fetched_at")
    .in("status",FORECASTABLE_STATUSES).not("team1_id","is",null).not("team2_id","is",null)
    .gt("scheduled_at",new Date(now+60_000).toISOString())
    .lte("scheduled_at",new Date(now+SHADOW_RECORD_WINDOW_MS).toISOString())
    .order("scheduled_at",{ascending:true}).limit(300);
  if(error)throw error;
  const valid=(fixtures??[]).filter((m:any)=>forecastableStatus(m,now)&&["BO1","BO3","BO5"].includes(String(m.format??"").toUpperCase()));
  if(!valid.length)return {recorded:0,eligible:0};
  const {data:existing,error:exErr}=await db.from("shadow_forecasts").select("match_id,model_version")
    .in("model_version",[SHADOW_GLICKO,SHADOW_ENSEMBLE,SHADOW_ENSEMBLE_V2]).in("match_id",valid.map((m:any)=>m.id));
  if(exErr)throw exErr;
  const have=new Set((existing??[]).map((r:any)=>r.match_id+"|"+r.model_version));
  const todo=valid.filter((m:any)=>!have.has(m.id+"|"+SHADOW_GLICKO)||!have.has(m.id+"|"+SHADOW_ENSEMBLE)||!have.has(m.id+"|"+SHADOW_ENSEMBLE_V2));
  if(!todo.length)return {recorded:0,eligible:valid.length};
  const cutoff=now-SHADOW_CLOCK_MARGIN_MS;
  const history=ctx?await ctx.history(new Date(cutoff).toISOString(),V6_COLS,20_000):await finishedHistory(db,new Date(cutoff).toISOString(),20_000,1000,V6_COLS);
  const out=buildSeriesLabForecasts(history,todo,cutoff);
  const byId=new Map<string,any>(todo.map((m:any)=>[m.id,m]));
  const drafts:ShadowForecastDraft[]=[];
  for(const r of out){
    const m=byId.get(r.id);const format=String(m.format).toUpperCase() as any;
    for(const [version,p,feat] of [[SHADOW_GLICKO,r.glicko,r.features],[SHADOW_ENSEMBLE,r.ensemble,r.features],[SHADOW_ENSEMBLE_V2,r.ensembleV2,r.featuresV2]] as const){
      if(have.has(m.id+"|"+version))continue;
      drafts.push({match_id:m.id,team1_id:m.team1_id,team2_id:m.team2_id,format,scheduled_at:m.scheduled_at,
        data_cutoff_at:new Date(cutoff).toISOString(),model_version:version,model_role:"challenger" as const,
        team1_prob:p,chosen_team_id:p>0.5?m.team1_id:p<0.5?m.team2_id:null,
        hashInput:`${version}|${m.id}|${m.team1_id}|${m.team2_id}|${format}|${m.scheduled_at}|${cutoff}|${history.length}|${p}`,
        coverage:{historySeries:history.length,trainRows:r.trainRows,rdTeam1:r.rdA,rdTeam2:r.rdB},
        inputs:{features:feat,resultDurationsHours:{BO1:2,BO3:5,BO5:8},oddsUsed:false}});
    }
  }
  return {...await insertDrafts(db,drafts),eligible:valid.length};
}

/** Market reference `market-correction-v1/beta0` (engine/market-correction-shadow.ts): T-24h until
 * kickoff, once per fixture (`upcoming`, or `postponed` with a known time: only this shadow), from the latest tradeable tick <= 30 min old observed before now and
 * before kickoff. Bounded reads: only pending fixtures, minimal columns, ordered pages, explicit
 * error at the cap. Runs right after `odds_serie` in the research job. Never a pick, gate, stake or vote. */
export async function recordShadowMarketCorrectionForecasts(db:Db,now=Date.now()):Promise<{recorded:number;eligible:number;refused?:number;refusedByReason?:Record<string,number>}>{
  const {marketCorrectionDraft,MARKET_SHADOW_PARAMS,SHADOW_MARKET_CORRECTION_VERSION}=await import("./engine/market-correction-shadow");
  const {data:fixtures,error}=await db.from("matches").select("id,status,scheduled_at,format,team1_id,team2_id")
    .in("status",["upcoming","postponed"]).not("team1_id","is",null).not("team2_id","is",null)
    .gt("scheduled_at",new Date(now+60_000).toISOString())
    .lte("scheduled_at",new Date(now+MARKET_SHADOW_PARAMS.windowMs).toISOString())
    .order("scheduled_at",{ascending:true}).order("id",{ascending:true}).limit(300);
  if(error)throw error;
  const valid=(fixtures??[]).filter((m:any)=>shadowEligible(m,now,MARKET_SHADOW_PARAMS.windowMs,true));
  if(!valid.length)return {recorded:0,eligible:0};
  const {data:existing,error:exErr}=await db.from("shadow_forecasts").select("match_id")
    .eq("model_version",SHADOW_MARKET_CORRECTION_VERSION).in("match_id",valid.map((m:any)=>m.id));
  if(exErr)throw exErr;
  const have=new Set((existing??[]).map((r:any)=>r.match_id));
  const todo=valid.filter((m:any)=>!have.has(m.id));
  if(!todo.length)return {recorded:0,eligible:valid.length};
  const ticks:any[]=[];
  const from=new Date(now-MARKET_SHADOW_PARAMS.maxQuoteAgeMs).toISOString(),until=new Date(now).toISOString();
  for(let i=0;i<todo.length;i+=50){
    const ids=todo.slice(i,i+50).map((m:any)=>m.id);
    for(let off=0;;off+=1000){
      if(off>=20_000)throw new Error("Ticks recentes acima do teto; nada foi cortado em silêncio.");
      const {data,error:tErr}=await db.from("polymarket_odds_ticks")
        .select("id,match_id,observed_at,tradeable,team1_id,team2_id,team1_ask,team1_bid,team2_ask,team2_bid")
        .in("match_id",ids).eq("tradeable",true).gte("observed_at",from).lte("observed_at",until)
        .order("match_id",{ascending:true}).order("observed_at",{ascending:true}).order("id",{ascending:true}).range(off,off+999);
      if(tErr)throw tErr;
      ticks.push(...(data??[]));
      if(!data||data.length<1000)break;
    }
  }
  const byMatch=new Map<string,any[]>();
  for(const t of ticks){const a=byMatch.get(t.match_id);if(a)a.push(t);else byMatch.set(t.match_id,[t]);}
  const quoted=todo.filter((m:any)=>byMatch.has(m.id));
  if(!quoted.length)return {recorded:0,eligible:valid.length};
  const {data:elo,error:eErr}=await db.from("shadow_forecasts").select("match_id,team1_id,team2_id,team1_prob,created_at")
    .eq("model_version",MARKET_SHADOW_PARAMS.modelVersion).in("match_id",quoted.map((m:any)=>m.id));
  if(eErr)throw eErr;
  const eloBy=new Map<string,any>((elo??[]).map((r:any)=>[r.match_id,r]));
  const drafts:ShadowForecastDraft[]=[];
  for(const m of quoted){
    const d=marketCorrectionDraft(m,byMatch.get(m.id)!,eloBy.get(m.id)??null,now);
    if(d)drafts.push(d);
  }
  return {...await insertDrafts(db,drafts),eligible:valid.length};
}
