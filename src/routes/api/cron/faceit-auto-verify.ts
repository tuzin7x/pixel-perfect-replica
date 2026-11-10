import {createFileRoute} from "@tanstack/react-router";
import {authorizedCronRequest} from "@/lib/cron-oidc.server";

/** No human approval for independent, exact SteamID matches.
 * Never promotes a nickname-only suggestion into model evidence.
 */
export const Route=createFileRoute("/api/cron/faceit-auto-verify")({
  server:{handlers:{POST:async({request})=>{
    if(!await authorizedCronRequest(request))
      return Response.json({error:"Não autorizado."},{status:401});
    const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");
    const {runFaceitAutoVerify}=await import("@/lib/faceit-auto-verify.server");
    return runFaceitAutoVerify(db);
  }}},
});
