import {createFileRoute} from "@tanstack/react-router";
import {authorizedCronRequest} from "@/lib/cron-oidc.server";

/** Narrow OIDC-authenticated, bounded PandaScore CS2 roster backfill.
 * It may insert verified PandaScore player identities and dated roster
 * observations. It cannot link FACEIT aliases or change model predictions.
 */
export const Route=createFileRoute("/api/cron/roster-backfill")({
  server:{handlers:{POST:async({request})=>{
    if(!await authorizedCronRequest(request))
      return Response.json({error:"Não autorizado."},{status:401});
    const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");
    const since=new Date(Date.now()-3*60_000).toISOString();
    const {data:running,error:readError}=await db.from("data_sync_logs")
      .select("id").eq("source_id","pandascore")
      .eq("job_type","roster_backfill_job")
      .eq("status","running").gte("started_at",since).limit(1);
    if(readError)return Response.json({error:"Falha ao consultar trabalhos ativos."},{status:500});
    if(running?.length)
      return Response.json({status:"skipped",reason:"already_running"},{status:202});
    const startedAt=new Date().toISOString();
    const {data:job,error:startError}=await db.from("data_sync_logs").insert({
      source_id:"pandascore",job_type:"roster_backfill_job",
      started_at:startedAt,status:"running",
    }).select("id").single();
    if(startError||!job)
      return Response.json({error:"Falha ao registrar importação."},{status:500});
    // Global heavy-job queue (DB incident 2026-11-09): yields to settlement, syncs,
    // research and ML; also closes the check-then-insert race of two calls.
    {
      const {heavyQueueCheck,markSkipped}=await import("@/lib/job-queue.server");
      const q=await heavyQueueCheck(db,{id:job.id,job_type:"roster_backfill_job",started_at:startedAt});
      if(!q.run){
        await markSkipped(db,job.id,q.reason).catch(()=>undefined);
        return Response.json({status:"skipped",reason:"queued",detail:q.reason},{status:202});
      }
    }
    try {
      const {seedPandascoreRosterIdentities}=await import(
        "@/lib/engine/pandascore-rosters.server");
      const result=await seedPandascoreRosterIdentities(db,{mode:"full"});
      // Active scene first: rosters of teams with a fixture in the last 90 days (batched list requests).
      try{
        const {importActiveRosters}=await import("@/lib/engine/pandascore-rosters.server");
        await importActiveRosters(db,{deadline:Date.now()+20_000,maxTeams:150});
      }catch{ /* logged inside; never fails the backfill */ }
      // Automatic FACEIT links (strong evidence only), bounded per run.
      try{
        const {discoverFaceitPlayerCandidates}=await import("@/lib/engine/faceit-discovery.server");
        await discoverFaceitPlayerCandidates(db,{regularLimit:6,priorityLimit:6});
        const {autoLinkPendingCandidates,discoverByTeammates}=await import("@/lib/engine/faceit-autolink.server");
        const dl=Date.now()+20_000;
        await autoLinkPendingCandidates(db,{deadline:dl,max:15});
        await discoverByTeammates(db,{deadline:dl,maxTeams:4});
      }catch{ /* FACEIT quota or transient errors never fail the backfill */ }
      const status=result.failures?"partial":"success";
      const {error:logError}=await db.from("data_sync_logs").update({
        status,finished_at:new Date().toISOString(),
        items_fetched:result.attemptedTeams,items_upserted:result.playersAdded,
        error_message:result.reason,
        details:{...result,scope:"all_verified_pandascore_cs2_teams",
          faceitAutoLinked:0,predictionsRewritten:0},
      }).eq("id",job.id);
      if(logError)throw new Error("Falha ao registrar resultado da importação.");
      return Response.json({status,attemptedTeams:result.attemptedTeams,
        playersAdded:result.playersAdded,
        teamsWithPlayers:result.teamsWithPlayers,
        failures:result.failures,reason:result.reason});
    } catch(error) {
      await db.from("data_sync_logs").update({
        status:"error",finished_at:new Date().toISOString(),
        error_message:error instanceof Error?error.message.slice(0,180):
          "Falha inesperada no importador.",
      }).eq("id",job.id);
      return Response.json({status:"error",
        error:"Falha na importação. Consulte os logs."},{status:500});
    }
  }}},
});
