import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";

export type ManualSettlementResult={
  status:"success"|"partial";settled:number;resolved:number;issues:string[];finishedAt:string;
};

/** Admin-only, manual "Conferir resultados agora". Runs the SAME idempotent
 * reconciler as the cron (pending rows only, official final results only):
 * it never creates picks, never edits odds/stakes/probabilities and never
 * scores a fixture without a format-consistent official score. */
export const runLedgerSettlement=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .handler(async({context}):Promise<ManualSettlementResult>=>{
    const {data:isAdmin,error:roleError}=await context.supabase.rpc("has_role",
      {_user_id:context.userId,_role:"admin"});
    if(roleError||!isAdmin)throw new Error("Acesso restrito a administradores.");
    const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
    const {settlePendingLedgers}=await import("@/lib/settlement/settlement.server");
    const startedAt=new Date().toISOString();
    const run=await settlePendingLedgers(supabaseAdmin);
    const finishedAt=new Date().toISOString();
    const settled=run.botPicksSettled+run.opinionsSettled+run.catalogSettled;
    const status=run.issues.length?"partial":"success";
    await supabaseAdmin.from("data_sync_logs").insert({
      source_id:"pandascore",job_type:"manual_settlement",status,
      started_at:startedAt,finished_at:finishedAt,items_fetched:0,items_upserted:settled,
      error_message:run.issues.length?run.issues.join(" | ").slice(0,1000):null,
      details:{mode:"manual_settlement",settlement:run},triggered_by:context.userId,
    });
    return {status,settled,resolved:run.predictionsResolved,issues:run.issues,finishedAt};
  });
