import {verifiedFinishedResult,type ParsedFaceitEvent} from "./faceit-webhook";
import {writeWithNewColumns} from "./provenance-write";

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
    const capture=import("./faceit-observation.server")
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
      .update({processing_status:"received",error_code:null})
      .eq("dedupe_key",ev.dedupeKey).eq("processing_status","verification_failed")
      .select("id").maybeSingle();
    if(!claimed)return "duplicate";
    rowId=claimed.id;
  }
  if(ev.event!=="match_status_finished"||!rowId)return "recorded";
  let status:"verified"|"verification_failed"|"mismatch";
  let result=null;let code:string|null=null;
  try{
    result=verifiedFinishedResult(await fetchOnce(ev.entityId),ev.entityId);
    status=result?"verified":"mismatch";
  }catch(e){
    status="verification_failed";
    code=e instanceof Error&&/^faceit_[a-z_0-9]+$/.test(e.message)?e.message:"network_error";
  }
  const now=new Date().toISOString();
  await supabaseAdmin.from("faceit_webhook_events").update({
    processing_status:status,verified_result:result as never,error_code:code,
    verified_at:status==="verified"?now:null,fetched_at:now,
    source_url:API+"/matches/"+encodeURIComponent(ev.entityId),
  }).eq("id",rowId);
  return status;
}
