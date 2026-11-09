import {createFileRoute} from "@tanstack/react-router";
import {authorizedCronRequest} from "@/lib/cron-oidc.server";

/** Scheduled finite agents, not an always-on server process.
 * 1. FACEIT auth probe 2. PandaScore roster identities 3. FACEIT discovery
 * 4. FACEIT evidence collector 5. Historical challenger trainer / release gate
 * (updatePredictionHistory). Incremental since 2026-11-09: each call runs the
 * agents that fit a 20-s budget and resumes at the next one on the following
 * call (lease + heavy-job queue + cursor; `model-agents.server.ts`).
 */
export const Route=createFileRoute("/api/cron/model-agents")({
  server:{handlers:{POST:async({request})=>{
    if(!await authorizedCronRequest(request))
      return Response.json({error:"Não autorizado."},{status:401});
    const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");
    const {runModelAgents}=await import("@/lib/model-agents.server");
    const r=await runModelAgents(db);
    return Response.json(r.body,{status:r.httpStatus});
  }}},
});
