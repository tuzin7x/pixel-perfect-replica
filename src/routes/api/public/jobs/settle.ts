import {createFileRoute} from "@tanstack/react-router";
import {authenticateCronRequest} from "@/integrations/supabase/cron-auth";

/**
 * Managed Lovable schedule: independent settlement of already-recorded
 * pre-game picks, separate from the PandaScore feed job. The scheduler aborts
 * after 5s (which cancels the handler), so when the Worker exposes waitUntil
 * the route replies 202 immediately and the whole run (lease, settlement,
 * final log status) happens in the background; data_sync_logs holds the real
 * outcome. Without waitUntil (local dev) it runs inline within a 3s budget
 * measured from request arrival. Never creates picks, odds or results.
 */
export const Route=createFileRoute("/api/public/jobs/settle")({
  server:{
    handlers:{
      POST:async({request})=>{
        const receivedAt=Date.now();
        const authFailure=await authenticateCronRequest(request);
        if(authFailure)return authFailure;
        try{
          const body=(await request.json()) as {scope?:unknown};
          if(body?.scope!=="ledgers")return Response.json({error:"Invalid scope"},{status:400});
        }catch{
          return Response.json({error:"Invalid JSON"},{status:400});
        }
        const {runScheduledSettlement,SETTLEMENT_BACKGROUND_BUDGET_MS}=await import("@/lib/scheduled-settlement.server");
        const {currentWaitUntil}=await import("@/lib/worker-context");
        const waitUntil=currentWaitUntil(request);
        if(waitUntil){
          waitUntil(runScheduledSettlement(undefined,{receivedAt,mode:"background",
            budgetMs:SETTLEMENT_BACKGROUND_BUDGET_MS}).catch(()=>undefined));
          return Response.json({status:"accepted"},{status:202});
        }
        const result=await runScheduledSettlement(undefined,{receivedAt,mode:"inline"});
        if(result.status==="skipped")return Response.json(result,{status:202});
        if(result.status==="error")return Response.json({status:"error",message:result.message},{status:500});
        return Response.json({status:result.status,settled:result.settled,resolved:result.resolved,issues:result.issues});
      },
    },
  },
});
