import {createFileRoute} from "@tanstack/react-router";
import {authenticateCronRequest} from "@/integrations/supabase/cron-auth";

/** Managed schedule: research/evaluation steps split from settlement (shadow
 * challengers, market snapshot, odds series, ML backup dispatch). Replies 202
 * and runs in waitUntil when available. Never creates or changes picks. */
export const Route=createFileRoute("/api/public/jobs/research")({
  server:{
    handlers:{
      POST:async({request})=>{
        const receivedAt=Date.now();
        const authFailure=await authenticateCronRequest(request);
        if(authFailure)return authFailure;
        try{
          const body=(await request.json()) as {scope?:unknown};
          if(body?.scope!=="research")return Response.json({error:"Invalid scope"},{status:400});
        }catch{
          return Response.json({error:"Invalid JSON"},{status:400});
        }
        const {runScheduledResearch}=await import("@/lib/scheduled-research.server");
        const {currentWaitUntil}=await import("@/lib/worker-context");
        const waitUntil=currentWaitUntil(request);
        if(waitUntil){
          waitUntil(runScheduledResearch({receivedAt}).catch(()=>undefined));
          return Response.json({status:"accepted"},{status:202});
        }
        const result=await runScheduledResearch({receivedAt,budgetMs:4_000});
        return Response.json(result,{status:result.status==="error"?500:200});
      },
    },
  },
});
