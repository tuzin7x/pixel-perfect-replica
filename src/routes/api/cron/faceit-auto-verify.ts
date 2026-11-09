import {createFileRoute} from "@tanstack/react-router";
import {authorizedCronRequest} from "@/lib/cron-oidc.server";

/** No human approval for independent, exact SteamID matches.
 * Never promotes a nickname-only suggestion into model evidence.
 */
export const Route=createFileRoute("/api/cron/faceit-auto-verify")({
  server:{handlers:{POST:async({request})=>{
    if(!await authorizedCronRequest(request))
      return Response.json({error:"Não autorizado."},{status:401});
    const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");
    const since=new Date(Date.now()-4*60_000).toISOString();
    const {data:running,error:readError}=await db.from("data_sync_logs")
      .select("id").eq("source_id","faceit")
      .eq("job_type","faceit_auto_verify_job")
      .eq("status","running").gte("started_at",since).limit(1);
    if(readError)return Response.json({error:"Falha ao verificar o agente."},{status:500});
    if(running?.length)
      return Response.json({status:"skipped",reason:"already_running"},{status:202});
    const startedAt=new Date().toISOString();
    const {data:job,error:startError}=await db.from("data_sync_logs").insert({
      source_id:"faceit",job_type:"faceit_auto_verify_job",
      status:"running",started_at:startedAt,
    }).select("id").single();
    if(startError||!job)
      return Response.json({error:"Falha ao registrar o agente."},{status:500});
    // Global heavy-job queue (DB incident 2026-11-09): yields to settlement, syncs,
    // research and ML; also closes the check-then-insert race of two calls.
    {
      const {heavyQueueCheck,markSkipped}=await import("@/lib/job-queue.server");
      const q=await heavyQueueCheck(db,{id:job.id,job_type:"faceit_auto_verify_job",started_at:startedAt});
      if(!q.run){
        await markSkipped(db,job.id,q.reason).catch(()=>undefined);
        return Response.json({status:"skipped",reason:"queued",detail:q.reason},{status:202});
      }
    }
    try {
      const {discoverFaceitPlayerCandidates}=await import(
        "@/lib/engine/faceit-discovery.server");
      // Six independent provider checks per invocation; cursor resumes on
      // next run. Other AI agents continue running every four hours.
      const result=await discoverFaceitPlayerCandidates(db,{
        regularLimit:3,priorityLimit:3,
      });
      const status=result.failures?"partial":"success";
      const {error:writeError}=await db.from("data_sync_logs").update({
        status,finished_at:new Date().toISOString(),
        items_fetched:result.scanned,items_upserted:result.automaticallyVerified,
        error_message:result.reason,
        details:{
          ...result,verification:"independent_official_steamid64_only",
          nicknameOnlyAutoApproved:0,manualReviewRequired:false,
        },
      }).eq("id",job.id);
      if(writeError)throw new Error("Falha ao registrar auditoria FACEIT.");
      return Response.json({status,scanned:result.scanned,
        automaticallyVerified:result.automaticallyVerified,
        candidatesFound:result.candidatesFound,failures:result.failures,
        reason:result.reason});
    }catch(error){
      await db.from("data_sync_logs").update({
        status:"error",finished_at:new Date().toISOString(),
        error_message:error instanceof Error?error.message.slice(0,200):
          "Falha não identificada.",
      }).eq("id",job.id);
      return Response.json({status:"error",
        error:"Falha na verificação; consulte os logs."},{status:500});
    }
  }}},
});
