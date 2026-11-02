import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** A logged-in user sees only authorized, validated ranking snapshots. */
export const getMonitoredRankings = createServerFn({method:"GET"})
  .middleware([requireSupabaseAuth])
  .handler(async()=>{
    const {readMonitoredRankingFeed}=await import("@/lib/firecrawl-ranking.server");
    return readMonitoredRankingFeed();
  });

export const getRankingIntegrationStatus = createServerFn({method:"GET"})
  .middleware([requireSupabaseAuth])
  .handler(async({context})=>{
    const {data:role,error}=await context.supabase.rpc("has_role",{
      _user_id:context.userId,_role:"admin",
    });
    if(error||!role)throw new Error("Acesso restrito a administradores.");
    const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
    const {data:latestReceipt}=await supabaseAdmin.from("data_sync_logs")
      .select("started_at,details")
      .eq("source_id","firecrawl").eq("job_type","ranking_webhook_receipt")
      .eq("status","success").order("started_at",{ascending:false})
      .limit(1).maybeSingle();
    const receipt=latestReceipt?.details;
    const details=receipt&&typeof receipt==="object"&&!Array.isArray(receipt)
      ?receipt as Record<string,unknown>:null;
    return {
      lastAuthenticatedWebhookAt:latestReceipt?.started_at??null,
      lastAuthenticatedWebhookEvent:typeof details?.eventType==="string"?details.eventType:null,
      citoRankingKeyConfigured:Boolean(process.env["CITO_API_KEY"]),
      licenseApproved:process.env["HLTV_RANKING_REUSE_APPROVED"]==="true",
      webhookSecretConfigured:Boolean(process.env["FIRECRAWL_WEBHOOK_SECRET"]),
      firecrawlKeyConfigured:Boolean(process.env["FIRECRAWL_API_KEY"]),
      webhookPath:"/api/webhooks/firecrawl-ranking",
      monitorId:process.env["FIRECRAWL_RANKING_MONITOR_ID"] || "01a19c4f-40dd-71a0-a85e-beeae5b88b1c",
    };
  });

/** Reads an existing monitor check, so no additional Firecrawl run is billed. */
export const importRankingCheck = createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .inputValidator((value:{checkId:string})=>{
    if(typeof value?.checkId!=="string" || !/^[a-f0-9-]{32,40}$/i.test(value.checkId))
      throw new Error("Identificador da verificação inválido.");
    return {checkId:value.checkId};
  })
  .handler(async({data,context})=>{
    const {data:role,error}=await context.supabase.rpc("has_role",{
      _user_id:context.userId,_role:"admin",
    });
    if(error||!role)throw new Error("Acesso restrito a administradores.");
    const {importExistingFirecrawlCheck}=await import("@/lib/firecrawl-ranking.server");
    return importExistingFirecrawlCheck(data.checkId);
  });
