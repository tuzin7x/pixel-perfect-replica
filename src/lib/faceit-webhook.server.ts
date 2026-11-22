import {verifiedFinishedResult,type ParsedFaceitEvent} from "@/lib/ingestion/faceit-webhook";
import {missingColumnError,writeWithNewColumns} from "./provenance-write";

const API="https://open.faceit.com/data/v4";

export type FetchMatch=(id:string)=>Promise<unknown>;

/** Read-only official re-check of a FACEIT match. Fixed host and path. */
export const fetchFaceitMatch:FetchMatch=async(id)=>{
  const key=process.env["FACEIT_API_KEY"];
  if(!key)throw new Error("faceit_key_missing");
  const r=await fetch(API+"/matches/"+encodeURIComponent(id),{
    headers:{Authorization:"Bearer "+key,Accept:"application/json"},
    cache:"no-store",signal:AbortSignal.timeout(6_000),
  });
  if(!r.ok)throw new Error("faceit_http_"+r.status);
  return r.json();
};

/**
 * Store the receipt once (unique dedupe_key), link only via an explicit
 * external_ids mapping, and re-check finished results with FACEIT's API.
 * Never touches predictions, picks, odds, stakes, matches or pre-game rows.
 */
export async function handleFaceitEvent(ev:ParsedFaceitEvent,fetchMatch:FetchMatch=fetchFaceitMatch,
  defer?:((work:Promise<unknown>)=>void)|null):
  Promise<"duplicate"|"recorded"|"verified"|"verification_failed"|"mismatch">{
  const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
  // One read of the match per event: the observation and the finished-result check share it.
  let fetched:Promise<unknown>|null=null;
  const fetchOnce:FetchMatch=(id)=>(fetched??=fetchMatch(id));
  const isMatch=ev.event!=="tournament_object_updated";
  let linked:string|null=null;
  if(isMatch){
    const {data}=await supabaseAdmin.from("external_ids").select("entity_id")
      .eq("source_id","faceit").eq("entity_type","match").eq("external_id",ev.entityId).maybeSingle();
    linked=data?.entity_id??null;
  }
  // source_id: migration 0150 (retried without it while that migration is pending).
  const {data:inserted,error}=await writeWithNewColumns([{
    dedupe_key:ev.dedupeKey,event:ev.event,faceit_event_id:ev.eventId,
    transaction_id:ev.transactionId,entity_id:ev.entityId,organizer_id:ev.organizerId,
    event_timestamp:ev.timestamp,linked_match_id:linked,
    demo_urls:ev.demoUrls.length?ev.demoUrls:null,source_id:"faceit",
    processing_status:ev.event==="match_status_finished"?"received":"recorded",
  }],["source_id"],(rows)=>supabaseAdmin.from("faceit_webhook_events").insert(rows[0]!).select("id").maybeSingle());
  let rowId=inserted?.id??null;
  // Lineups and picked maps as a dated observation (migration 0160). Only for a NEW receipt
  // (a retry of the same event saw nothing new); best effort, after the reply when possible.
  if(isMatch&&!error){
    const capture=import("@/lib/ingestion/faceit-observation.server")
      .then(({captureFaceitObservation})=>captureFaceitObservation(supabaseAdmin,ev.entityId,fetchOnce))
      .catch(()=>undefined);
    if(defer)defer(capture);else await capture;
  }
  if(error){
    if(error.code!=="23505")throw new Error("store_failed");
    if(ev.event!=="match_status_finished")return "duplicate";
    // A FACEIT retry may re-attempt a verification that failed on the network.
    // Claim it atomically so concurrent retries never verify twice.
    const {data:claimed}=await supabaseAdmin.from("faceit_webhook_events")
      .update({processing_status:"received",error_code:null,fetched_at:new Date().toISOString()})
      .eq("dedupe_key",ev.dedupeKey).eq("processing_status","verification_failed")
      .select("id").maybeSingle();
    if(!claimed)return "duplicate";
    rowId=claimed.id;
  }
  if(ev.event!=="match_status_finished"||!rowId)return "recorded";
  return verifyReceipt(supabaseAdmin,rowId,ev.entityId,await readAttempts(supabaseAdmin,rowId),fetchOnce);
}

// ---- Re-audit F11 (2026-11-14): durable, bounded retry of a failed result check ----
// The webhook answers 202 to `verification_failed` (FACEIT then never sends the event again), so the
// hourly FACEIT job re-checks due receipts itself. 89 receipts were stuck on 2026-11-14 (faceit_http_429).
/** Result checks per receipt (the first one at receipt included); at the cap the row stays final. */
export const FACEIT_VERIFY_MAX_ATTEMPTS=6;
/** Wait before attempt n+1 after n failed attempts (index n-1): gentle on FACEIT's rate limit. */
export const FACEIT_VERIFY_BACKOFF_MS=[10*60_000,30*60_000,2*3600_000,6*3600_000,24*3600_000] as const;
/** Receipts re-checked per run of the job, and how far back a receipt is still re-checked. */
export const FACEIT_RETRY_BATCH=5;
export const FACEIT_RETRY_MAX_AGE_MS=30*24*3600_000;
const RETRY_COLS=["verify_attempts","next_verify_at"] as const;

/** Pure: next attempt time after `attempts` checks failed; null = cap reached (final). */
export function nextVerifyAt(attempts:number,now:number):string|null{
  if(attempts>=FACEIT_VERIFY_MAX_ATTEMPTS)return null;
  const wait=FACEIT_VERIFY_BACKOFF_MS[Math.max(0,Math.min(attempts,FACEIT_VERIFY_BACKOFF_MS.length)-1)]!;
  return new Date(now+wait).toISOString();
}

type Db=any;
async function readAttempts(db:Db,rowId:string):Promise<number>{
  const {data,error}=await db.from("faceit_webhook_events").select("verify_attempts").eq("id",rowId).maybeSingle();
  return error?0:Math.max(0,Number(data?.verify_attempts)||0);
}

/** One result check of a claimed receipt (status `received`), stored with the attempt count and the
 * next slot. A missing API key is not an attempt (the receipt waits for the key, never loops). */
export async function verifyReceipt(db:Db,rowId:string,entityId:string,attemptsBefore:number,
  fetchMatch:FetchMatch,clock:()=>number=Date.now):Promise<"verified"|"verification_failed"|"mismatch">{
  let status:"verified"|"verification_failed"|"mismatch";
  let result=null;let code:string|null=null;
  try{
    result=verifiedFinishedResult(await fetchMatch(entityId),entityId);
    status=result?"verified":"mismatch";
  }catch(e){
    status="verification_failed";
    code=e instanceof Error&&/^faceit_[a-z_0-9]+$/.test(e.message)?e.message:"network_error";
  }
  const at=clock(),now=new Date(at).toISOString();
  const keyMissing=code==="faceit_key_missing";
  const attempts=keyMissing?attemptsBefore:attemptsBefore+1;
  const row={
    processing_status:status,verified_result:result as never,error_code:code,
    verified_at:status==="verified"?now:null,fetched_at:now,
    source_url:API+"/matches/"+encodeURIComponent(entityId),
    verify_attempts:attempts,
    next_verify_at:status!=="verification_failed"?null:keyMissing?now:nextVerifyAt(attempts,at),
  };
  // Until migration 0178 is applied the same update is retried without the two retry columns.
  const first=await db.from("faceit_webhook_events").update(row).eq("id",rowId);
  if(missingColumnError(first?.error,RETRY_COLS)){
    const {verify_attempts:_a,next_verify_at:_n,...rest}=row;
    await db.from("faceit_webhook_events").update(rest).eq("id",rowId);
  }
  return status;
}

export type FaceitRetrySummary={due:number;retried:number;verified:number;mismatch:number;failed:number;
  exhausted:number|null;requeued?:number;skipped?:"faceit_key_missing"|"migration_pending"};

/** Re-checks the receipts whose result check failed and whose next slot is due (at most `limit`), each
 * claimed atomically like a FACEIT retry (never verified twice). `exhausted` = receipts at the cap. */
/** Time a re-check may take (the API timeout plus the write): none starts with less than this left. */
export const FACEIT_RETRY_STEP_MS=7_000;
/** A claim (status `received`, claim time in fetched_at) nobody finished in this long is dead: a check takes <= 6 s. */
export const FACEIT_CLAIM_STALE_MS=10*60_000;

/** A worker that died between a claim and its result left the receipt `received` for good: such a claim
 * goes back to the retry queue as an interrupted attempt (counted, so it cannot loop). Compare-and-set on
 * the claim time: a live claim (newer) is never touched. Returns how many were requeued. */
async function requeueDeadClaims(db:Db,now:number):Promise<number>{
  const before=new Date(now-FACEIT_CLAIM_STALE_MS).toISOString();
  const base=()=>db.from("faceit_webhook_events").select("id,verify_attempts,fetched_at")
    .eq("event","match_status_finished").eq("processing_status","received");
  const [claimed,neverChecked]=await Promise.all([
    base().lt("fetched_at",before).limit(FACEIT_RETRY_BATCH),
    base().is("fetched_at",null).lt("received_at",before).limit(FACEIT_RETRY_BATCH),
  ]);
  let n=0;
  for(const r of [...(claimed.data??[]),...(neverChecked.data??[])] as {id:string;verify_attempts:number|null;fetched_at:string|null}[]){
    const attempts=Math.max(0,Number(r.verify_attempts)||0)+1;
    let q=db.from("faceit_webhook_events").update({processing_status:"verification_failed",error_code:"interrupted",
      verify_attempts:attempts,next_verify_at:nextVerifyAt(attempts,now)}).eq("id",r.id).eq("processing_status","received");
    q=r.fetched_at===null?q.is("fetched_at",null):q.eq("fetched_at",r.fetched_at);
    const {data:moved}=await q.select("id").maybeSingle();
    if(moved)n++;
  }
  return n;
}
export async function retryFaceitVerifications(db:Db,opts:{now?:number;limit?:number;fetchMatch?:FetchMatch;
  deadline?:number;clock?:()=>number}={}):Promise<FaceitRetrySummary>{
  const now=opts.now??Date.now();
  const out:FaceitRetrySummary={due:0,retried:0,verified:0,mismatch:0,failed:0,exhausted:null};
  const {count}=await db.from("faceit_webhook_events").select("id",{count:"exact",head:true})
    .eq("processing_status","verification_failed").gte("verify_attempts",FACEIT_VERIFY_MAX_ATTEMPTS);
  out.exhausted=typeof count==="number"?count:null;
  if(!opts.fetchMatch&&!process.env["FACEIT_API_KEY"])return {...out,skipped:"faceit_key_missing"};
  out.requeued=await requeueDeadClaims(db,now).catch(()=>0);
  const {data,error}=await db.from("faceit_webhook_events").select("id,entity_id,verify_attempts")
    .eq("event","match_status_finished").eq("processing_status","verification_failed")
    .lt("verify_attempts",FACEIT_VERIFY_MAX_ATTEMPTS).lte("next_verify_at",new Date(now).toISOString())
    .gte("received_at",new Date(now-FACEIT_RETRY_MAX_AGE_MS).toISOString())
    .order("next_verify_at",{ascending:true}).limit(opts.limit??FACEIT_RETRY_BATCH);
  if(error){
    if(missingColumnError(error,RETRY_COLS))return {...out,skipped:"migration_pending"};
    throw new Error("faceit_retry_read_failed");
  }
  const fetchMatch=opts.fetchMatch??fetchFaceitMatch;
  const clock=opts.clock??Date.now;
  for(const r of (data??[]) as {id:string;entity_id:string;verify_attempts:number|null}[]){
    out.due++;
    if(opts.deadline!==undefined&&clock()>opts.deadline-FACEIT_RETRY_STEP_MS)continue; // next run
    // The claim time is kept in fetched_at (overwritten by the result moments later): a claim that never
    // finishes is requeued by requeueDeadClaims on a later run.
    const {data:claimed}=await db.from("faceit_webhook_events").update({processing_status:"received",fetched_at:new Date(clock()).toISOString()})
      .eq("id",r.id).eq("processing_status","verification_failed").select("id").maybeSingle();
    if(!claimed)continue; // a FACEIT retry or another run took it
    out.retried++;
    const status=await verifyReceipt(db,r.id,r.entity_id,Math.max(0,Number(r.verify_attempts)||0),fetchMatch,()=>now);
    if(status==="verified")out.verified++;else if(status==="mismatch")out.mismatch++;else out.failed++;
  }
  return out;
}
