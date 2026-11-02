import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Automatically repair historic stage-only tournament names as the admin
 * browses the app. The short-term server log guard avoids duplicate API usage
 * across browser tabs. No token or raw API response is exposed to clients.
 */
export const autoResolveTournamentNames = createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .handler(async ({context})=>{
    const {data:admin,error:roleError}=await context.supabase.rpc("has_role",{
      _user_id:context.userId,_role:"admin",
    });
    if(roleError||!admin)throw new Error("Apenas o administrador pode iniciar a identificação.");

    const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
    const since=new Date(Date.now()-15*60_000).toISOString();
    const {data:recent,error:logError}=await supabaseAdmin.from("data_sync_logs")
      .select("id").eq("source_id","pandascore")
      .eq("job_type","title_lookup").gte("started_at",since).limit(1);
    if(logError)throw new Error("Falha ao verificar o ciclo de identificação.");
    if(recent?.length)return {status:"recent" as const,checked:0,resolved:0,pending:null as number|null};

    const {data:job,error:insertError}=await supabaseAdmin.from("data_sync_logs")
      .insert({source_id:"pandascore",job_type:"title_lookup",status:"running",
        started_at:new Date().toISOString(),triggered_by:context.userId})
      .select("id").single();
    if(insertError||!job)throw new Error("Falha ao iniciar a identificação de torneios.");
    try {
      const {backfillPandascoreTournamentTitles}=await import("./pandascore-titles.server");
      const result=await backfillPandascoreTournamentTitles(50);
      await supabaseAdmin.from("data_sync_logs").update({
        status:"success",finished_at:new Date().toISOString(),
        items_fetched:result.checked,items_upserted:result.resolved,
        error_message:result.skipped==="credentials_or_license"
          ?"Identificação indisponível: verificar credencial e licença."
          :"Campeonatos identificados automaticamente: "+result.resolved,
      }).eq("id",job.id);
      return {status:"ok" as const,checked:result.checked,
        resolved:result.resolved,pending:result.pending};
    } catch(error) {
      await supabaseAdmin.from("data_sync_logs").update({
        status:"error",finished_at:new Date().toISOString(),
        error_message:error instanceof Error?error.message.slice(0,180):"Falha na identificação de campeonatos",
      }).eq("id",job.id);
      throw new Error("Identificação de campeonatos indisponível. Consulte os logs.");
    }
  });
