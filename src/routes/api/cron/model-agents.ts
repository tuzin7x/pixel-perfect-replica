import {createFileRoute} from "@tanstack/react-router";
import {authorizedCronRequest} from "@/lib/cron-oidc.server";

/** Scheduled finite agents, not an always-on server process.
 * 1. FACEIT source observer 2. Historical challenger trainer
 * 3. Statistical release gate, with auditable source logs.
 * 4. Immutable pregame ledger settlement via updatePredictionHistory.
 */
export const Route=createFileRoute("/api/cron/model-agents")({
  server:{handlers:{POST:async({request})=>{
    if(!await authorizedCronRequest(request))
      return Response.json({error:"Não autorizado."},{status:401});
    const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");
    const since=new Date(Date.now()-20*60_000).toISOString();
    const {data:running,error:checkError}=await db.from("data_sync_logs")
      .select("id").eq("source_id","faceit").eq("job_type","model_agents")
      .eq("status","running").gte("started_at",since).limit(1);
    if(checkError)return Response.json({error:"Falha no controle da execução."},{status:500});
    if(running?.length)return Response.json({status:"skipped",reason:"already_running"},{status:202});
    const {data:job,error:startError}=await db.from("data_sync_logs").insert({
      source_id:"faceit",job_type:"model_agents",status:"running",
      started_at:new Date().toISOString(),
    }).select("id").single();
    if(startError||!job)return Response.json({error:"Falha no registro do ciclo."},{status:500});
    try{
      // Verify the FACEIT API key with an actual authenticated GET, rather
      // than assuming an environment variable means the provider accepted it.
      const {probeFaceitConnection}=await import("@/lib/providers/faceit.server");
      const faceitAuth=await probeFaceitConnection();
      // The canonical PandaScore players table was previously empty.
      // Import source-linked player identities before attempting any mapping.
      // These are unconfirmed roster observations, NOT trusted FACEIT links.
      const {seedPandascoreRosterIdentities}=await import("@/lib/engine/pandascore-rosters.server");
      const roster=await seedPandascoreRosterIdentities(db);
      // Discover FACEIT profiles for imported players, but never
      // count name-only candidates as verified training identities.
      const {discoverFaceitPlayerCandidates}=await import("@/lib/engine/faceit-discovery.server");
      const discovery=await discoverFaceitPlayerCandidates(db);
      const {refreshFaceitEvidence}=await import("@/lib/engine/enrichment-jobs.server");
      const source=await refreshFaceitEvidence(db);
      const {updatePredictionHistory}=await import("@/lib/engine/prediction-jobs.server");
      const model=await updatePredictionHistory();
      // A successful HTTP request is not proof that model, history and
      // collector all worked. Partial runs must be visible to operators.
      const status=source.ready&&model.botLedgerReady&&
        discovery.failures===0&&roster.failures===0?"success":"partial";
      const {error:logError}=await db.from("data_sync_logs").update({
        status,finished_at:new Date().toISOString(),
        items_fetched:source.scanned,items_upserted:source.stored,
        error_message:source.reason??model.botLedgerIssue??
          discovery.reason??roster.reason??null,
        details:{
          collector:"FACEIT server data v4",trainer:"chronological_24h_embargo",
          training:"Elo + source snapshots",release:"strict challenger gate",
          faceitAuth:{authenticated:faceitAuth.authenticated,game:faceitAuth.game,
            checkedAt:faceitAuth.checkedAt},
          roster,discovery,
          faceit:source,
          oddsMakerBo3Eligible:model.oddsMakerBo3Eligible,
          oddsMakerBo3TestCount:model.oddsMakerBo3TestCount,
          oddsMakerBo3Brier:model.oddsMakerBo3Brier,
          oddsMakerBo3WilsonLower:model.oddsMakerBo3WilsonLower,
          oddsMakerBo3Reason:model.oddsMakerBo3Reason,
          enrichedModelEligible:model.enrichedModelEligible,
          enrichedModelReason:model.enrichedModelReason,
          enrichedTrainSize:model.enrichedTrainSize,
          enrichedHoldoutSize:model.enrichedHoldoutSize,
          enrichedFaceitSamples:model.enrichedFaceitSamples,
          enrichedAwpySamples:model.enrichedAwpySamples,
          enrichedBrier:model.enrichedBrier,enrichedEloBrier:model.enrichedEloBrier,
          botPicksAdded:model.botPicksAdded,botPicksSettled:model.botPicksSettled,
          botLedgerReady:model.botLedgerReady,
          botLedgerIssue:model.botLedgerIssue,
          predictionsInserted:model.predictionsInserted,
          predictionsResolved:model.predictionsResolved,
        },
      }).eq("id",job.id);
      if(logError)throw new Error("Falha no registro da auditoria de agentes.");
      return Response.json({status,
        faceitAuth:{authenticated:faceitAuth.authenticated},
        roster,discovery,faceit:source,
        model:{eligible:model.enrichedModelEligible,
          reason:model.enrichedModelReason,train:model.enrichedTrainSize,
          holdout:model.enrichedHoldoutSize,
          faceitSamples:model.enrichedFaceitSamples,
          awpySamples:model.enrichedAwpySamples}});
    }catch(error){
      await db.from("data_sync_logs").update({
        status:"error",finished_at:new Date().toISOString(),
        error_message:error instanceof Error?error.message.slice(0,200):"Erro desconhecido",
      }).eq("id",job.id);
      return Response.json({status:"error",message:"Falha no pipeline; consulte logs."},
        {status:500});
    }
  }}},
});
