import {verifiedFinishedResult,type ParsedFaceitEvent} from "./faceit-webhook";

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
export async function handleFaceitEvent(ev:ParsedFaceitEvent,fetchMatch:FetchMatch=fetchFaceitMatch):
  Promise<"duplicate"|"recorded"|"verified"|"verification_failed"|"mismatch">{
  const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
  const isMatch=ev.event!=="tournament_object_updated";
  let linked:string|null=null;
  if(isMatch){
    const {data}=await supabaseAdmin.from("external_ids").select("entity_id")
      .eq("source_id","faceit").eq("entity_type","match").eq("external_id",ev.entityId).maybeSingle();
    linked=data?.entity_id??null;
  }
  const {data:inserted,error}=await supabaseAdmin.from("faceit_webhook_events").insert({
    dedupe_key:ev.dedupeKey,event:ev.event,faceit_event_id:ev.eventId,
    transaction_id:ev.transactionId,entity_id:ev.entityId,organizer_id:ev.organizerId,
    event_timestamp:ev.timestamp,linked_match_id:linked,
    demo_urls:ev.demoUrls.length?ev.demoUrls:null,
    processing_status:ev.event==="match_status_finished"?"received":"recorded",
  }).select("id").maybeSingle();
  if(error){
    if(error.code==="23505")return "duplicate";
    throw new Error("store_failed");
  }
  if(ev.event!=="match_status_finished"||!inserted)return "recorded";
  let status:"verified"|"verification_failed"|"mismatch";
  let result=null;let code:string|null=null;
  try{
    result=verifiedFinishedResult(await fetchMatch(ev.entityId),ev.entityId);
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
  }).eq("id",inserted.id);
  return status;
}
