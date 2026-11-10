import {createFileRoute} from "@tanstack/react-router";
import {authorizedCronRequest} from "@/lib/cron-oidc.server";

/** Narrow OIDC-authenticated, bounded PandaScore CS2 roster backfill.
 * It may insert verified PandaScore player identities and dated roster
 * observations. It cannot link FACEIT aliases or change model predictions.
 */
export const Route=createFileRoute("/api/cron/roster-backfill")({
  server:{handlers:{POST:async({request})=>{
    if(!await authorizedCronRequest(request))
      return Response.json({error:"Não autorizado."},{status:401});
    const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");
    const {runRosterBackfill}=await import("@/lib/roster-backfill.server");
    return runRosterBackfill(db);
  }}},
});
