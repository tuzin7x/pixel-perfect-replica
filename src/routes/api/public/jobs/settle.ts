import {createFileRoute} from "@tanstack/react-router";
import {authenticateCronRequest} from "@/integrations/supabase/cron-auth";

/**
 * Managed Lovable schedule: independent settlement of already-recorded
 * pre-game picks, separate from the PandaScore feed job. Runs inline within
 * a short budget so it completes before the scheduler's HTTP timeout and
 * never depends on waitUntil. Never creates picks, odds or results.
 */
export const Route=createFileRoute("/api/public/jobs/settle")({
  server:{
    handlers:{
      POST:async({request})=>{
        const authFailure=await authenticateCronRequest(request);
        if(authFailure)return authFailure;
        try{
          const body=(await request.json()) as {scope?:unknown};
          if(body?.scope!=="ledgers")return Response.json({error:"Invalid scope"},{status:400});
        }catch{
          return Response.json({error:"Invalid JSON"},{status:400});
        }
        const {runScheduledSettlement}=await import("@/lib/scheduled-settlement.server");
        const result=await runScheduledSettlement();
        if(result.status==="skipped")return Response.json(result,{status:202});
        if(result.status==="error")return Response.json({status:"error",message:result.message},{status:500});
        return Response.json({status:result.status,settled:result.settled,resolved:result.resolved,issues:result.issues});
      },
    },
  },
});
