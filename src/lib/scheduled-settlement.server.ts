/**
 * Independent scheduled reconciler for already-recorded pre-game picks,
 * separate from the PandaScore feed/live job. Callers MUST authenticate first.
 *
 * Why it runs in the background: the managed scheduler aborts the HTTP call
 * after 5s and the platform then cancels the handler. Production showed
 * requests whose handler only reached the log insert ~3s after arrival (cold
 * start), so an inline run with a 3.5s budget measured from the insert was
 * cut mid-work and its row stayed "running" until the 3-minute reaper. The
 * route now replies 202 at once and runs claim + settlement via waitUntil.
 *
 * - Lease: check, insert, then re-check. If an older "running" row inside
 *   the lease window exists (or one with the same start and smaller id), this
 *   run marks itself "skipped": two overlapping runs cannot both settle.
 * - Status is "success" only when every step ran without issue; deferred or
 *   failed steps make it "partial"; a throw or the watchdog makes it "error".
 *   The final write happens in every path the worker is still alive for.
 * - Idempotent: only pending rows are touched and outcomes are fill-once, so
 *   a retry after an interrupted run never settles twice.
 */
import type {SettlementRun} from "@/lib/settlement/settlement.server";

export const SETTLEMENT_JOB_TYPE="scheduled_settlement";
export const SETTLEMENT_LEASE_MS=2*60_000;
/** Inline fallback (no waitUntil): whole request must end before the 5s scheduler cut. */
export const SETTLEMENT_BUDGET_MS=3_000;
/** Background run: steps starting after this (from request arrival) are deferred. */
export const SETTLEMENT_BACKGROUND_BUDGET_MS=12_000;
/** Watchdog: stop waiting and record an error well before the ~30s waitUntil limit. */
export const SETTLEMENT_HARD_STOP_MS=20_000;
export const SETTLEMENT_WATCHDOG_MESSAGE="Tempo máximo excedido: a liquidação não terminou dentro do limite; o registro foi encerrado como erro. Resultados já gravados são definitivos e a próxima execução retoma só o que ficou pendente.";

export type ScheduledSettlementResult=
  |{status:"skipped";reason:"already_running"}
  |{status:"success"|"partial";settled:number;resolved:number;issues:string[];settlement:SettlementRun}
  |{status:"error";message:string};

type Opts={receivedAt?:number;budgetMs?:number;hardStopMs?:number;mode?:"inline"|"background";
  /** Test seam: inject the database and reconciler instead of loading them. */
  deps?:{db:any;settle:(db:any,o:{deadline?:number;onStep?:(name:string)=>void})=>Promise<SettlementRun>}};

const timeout=(ms:number)=>new Promise<"timeout">(resolve=>setTimeout(()=>resolve("timeout"),ms));

export async function runScheduledSettlement(now=()=>Date.now(),opts:Opts={}):Promise<ScheduledSettlementResult>{
  const receivedAt=opts.receivedAt??now();
  const budgetMs=opts.budgetMs??SETTLEMENT_BUDGET_MS;
  const hardStopMs=opts.hardStopMs??SETTLEMENT_HARD_STOP_MS;
  const supabaseAdmin=opts.deps?.db??(await import("@/integrations/supabase/client.server")).supabaseAdmin;
  const settlePendingLedgers=opts.deps?.settle??(await import("@/lib/settlement/settlement.server")).settlePendingLedgers;
  const started=now();
  const since=new Date(started-SETTLEMENT_LEASE_MS).toISOString();
  const activeRuns=()=>supabaseAdmin.from("data_sync_logs")
    .select("id,started_at").eq("job_type",SETTLEMENT_JOB_TYPE).eq("status","running")
    .gte("started_at",since).order("started_at",{ascending:true}).limit(20);
  const {data:active,error:leaseError}=await activeRuns();
  if(leaseError)return {status:"error",message:"Falha ao verificar execução em andamento."};
  if(active?.length)return {status:"skipped",reason:"already_running"};
  const baseDetails={mode:"settlement",run:opts.mode??"inline",budgetMs,
    receivedAt:new Date(receivedAt).toISOString(),claimDelayMs:started-receivedAt};
  const {data:job,error:startError}=await supabaseAdmin.from("data_sync_logs").insert({
    source_id:"pandascore",job_type:SETTLEMENT_JOB_TYPE,status:"running",
    started_at:new Date(started).toISOString(),details:baseDetails,
  }).select("id").single();
  if(startError||!job)return {status:"error",message:"Falha ao registrar a liquidação."};
  const finish=async(fields:Record<string,unknown>)=>{
    const {error}=await supabaseAdmin.from("data_sync_logs")
      .update({finished_at:new Date(now()).toISOString(),...fields}).eq("id",job.id).eq("status","running");
    return error;
  };
  // Close the check-then-insert race: the oldest running row owns the lease.
  const {data:owners,error:recheckError}=await activeRuns();
  if(recheckError){
    await finish({status:"error",error_message:"Falha ao confirmar exclusividade da liquidação."});
    return {status:"error",message:"Falha ao confirmar exclusividade da liquidação."};
  }
  const owner=(owners??[]).slice().sort((a:any,b:any)=>
    a.started_at===b.started_at?String(a.id).localeCompare(String(b.id)):Date.parse(a.started_at)-Date.parse(b.started_at))[0];
  if(owner&&owner.id!==job.id){
    await finish({status:"skipped",error_message:"Outra liquidação já estava em andamento; nada foi alterado."});
    return {status:"skipped",reason:"already_running"};
  }
  // Last step started, written with a watchdog error so a cut run says where it stopped.
  let phase="inicio";
  try{
    const work=settlePendingLedgers(supabaseAdmin,{deadline:receivedAt+budgetMs,onStep:(name)=>{phase=name;}});
    work.catch(()=>undefined); // a late rejection after the watchdog must not go unhandled
    const raced=await Promise.race([work,timeout(Math.max(0,receivedAt+hardStopMs-now()))]);
    if(raced==="timeout")throw new Error(SETTLEMENT_WATCHDOG_MESSAGE);
    const run=raced;
    const settled=run.opinionsSettled+run.botPicksSettled+run.catalogSettled+(run.arenaPicksSettled??0);
    const status=run.issues.length?"partial":"success";
    const finishError=await finish({
      status,items_fetched:0,items_upserted:settled,
      error_message:run.issues.length?run.issues.join(" | ").slice(0,1000):null,
      details:{...baseDetails,durationMs:now()-started,totalMs:now()-receivedAt,settlement:run},
    });
    if(finishError)throw new Error("Falha ao registrar conclusão da liquidação.");
    return {status,settled,resolved:run.predictionsResolved,issues:run.issues,settlement:run};
  }catch(error){
    const message=error instanceof Error?error.message.slice(0,300):"Erro desconhecido";
    await finish({status:"error",error_message:message,
      details:{...baseDetails,durationMs:now()-started,totalMs:now()-receivedAt,phase}}).catch(()=>undefined);
    return {status:"error",message};
  }
}
