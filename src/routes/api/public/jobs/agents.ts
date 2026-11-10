import {createFileRoute} from "@tanstack/react-router";
import {authenticateCronRequest} from "@/integrations/supabase/cron-auth";

/** Managed schedule (every 20 min): one overdue HTTP-only agent per call (FACEIT identity
 * checks, roster backfill, model agents), which used to run only from GitHub Actions
 * (`managed-agents.server.ts`). Replies 202 and works in waitUntil. Never changes a pick. */
export const Route=createFileRoute("/api/public/jobs/agents")({
  server:{
    handlers:{
      POST:async({request})=>{
        const authFailure=await authenticateCronRequest(request);
        if(authFailure)return authFailure;
        try{
          const body=(await request.json()) as {scope?:unknown};
          if(body?.scope!=="agents")return Response.json({error:"Invalid scope"},{status:400});
        }catch{
          return Response.json({error:"Invalid JSON"},{status:400});
        }
        const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");
        const {runManagedAgents}=await import("@/lib/managed-agents.server");
        const {currentWaitUntil}=await import("@/lib/worker-context");
        const waitUntil=currentWaitUntil(request);
        if(waitUntil){
          waitUntil(runManagedAgents(db).catch(()=>undefined));
          return Response.json({status:"accepted"},{status:202});
        }
        const result=await runManagedAgents(db);
        return Response.json(result,{status:200});
      },
    },
  },
});
