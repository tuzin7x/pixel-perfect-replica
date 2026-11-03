/**
 * Independent, short scheduled reconciler for already-recorded pre-game
 * picks. Runs INLINE (no waitUntil dependency) with a hard time budget so it
 * always finishes before the managed scheduler's HTTP timeout, separate from
 * the PandaScore feed/live job. Callers MUST authenticate first.
 *
 * - Lease: a "scheduled_settlement" row younger than SETTLEMENT_LEASE_MS
 *   means another run owns the work; older rows are reaped as interrupted.
 * - The log row is "success" only when every step ran without issue;
 *   deferred or failed steps make it "partial", a thrown error "error".
 * - Idempotent: only pending rows are touched and outcomes are fill-once.
 */
import type {SettlementRun} from "./settlement.server";

export const SETTLEMENT_JOB_TYPE="scheduled_settlement";
export const SETTLEMENT_LEASE_MS=2*60_000;
export const SETTLEMENT_BUDGET_MS=3_500;

export type ScheduledSettlementResult=
  |{status:"skipped";reason:"already_running"}
  |{status:"success"|"partial";settled:number;resolved:number;issues:string[];settlement:SettlementRun}
  |{status:"error";message:string};

export async function runScheduledSettlement(now=()=>Date.now()):Promise<ScheduledSettlementResult>{
  const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
  const {reapStaleSyncJobs,settlePendingLedgers}=await import("./settlement.server");
  const started=now();
  try{await reapStaleSyncJobs(supabaseAdmin,started);}catch{/* best effort; reported by the next run */}
  const {data:active,error:leaseError}=await supabaseAdmin.from("data_sync_logs")
    .select("id").eq("job_type",SETTLEMENT_JOB_TYPE).eq("status","running")
    .gte("started_at",new Date(started-SETTLEMENT_LEASE_MS).toISOString()).limit(1);
  if(leaseError)return {status:"error",message:"Falha ao verificar execução em andamento."};
  if(active?.length)return {status:"skipped",reason:"already_running"};
  const {data:job,error:startError}=await supabaseAdmin.from("data_sync_logs").insert({
    source_id:"pandascore",job_type:SETTLEMENT_JOB_TYPE,status:"running",
    started_at:new Date(started).toISOString(),details:{mode:"settlement",budgetMs:SETTLEMENT_BUDGET_MS},
  }).select("id").single();
  if(startError||!job)return {status:"error",message:"Falha ao registrar a liquidação."};
  try{
    const run=await settlePendingLedgers(supabaseAdmin,{deadline:started+SETTLEMENT_BUDGET_MS});
    const settled=run.opinionsSettled+run.botPicksSettled+run.catalogSettled;
    const status=run.issues.length?"partial":"success";
    const {error:finishError}=await supabaseAdmin.from("data_sync_logs").update({
      status,finished_at:new Date(now()).toISOString(),items_fetched:0,items_upserted:settled,
      error_message:run.issues.length?run.issues.join(" | ").slice(0,1000):null,
      details:{mode:"settlement",budgetMs:SETTLEMENT_BUDGET_MS,durationMs:now()-started,settlement:run},
    }).eq("id",job.id);
    if(finishError)throw new Error("Falha ao registrar conclusão da liquidação.");
    return {status,settled,resolved:run.predictionsResolved,issues:run.issues,settlement:run};
  }catch(error){
    const message=error instanceof Error?error.message.slice(0,300):"Erro desconhecido";
    await supabaseAdmin.from("data_sync_logs").update({
      status:"error",finished_at:new Date(now()).toISOString(),error_message:message,
    }).eq("id",job.id);
    return {status:"error",message};
  }
}
