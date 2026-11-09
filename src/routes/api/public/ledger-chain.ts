import {createFileRoute} from "@tanstack/react-router";

/** Public, read-only: both sealed chains (picks and results), oldest first, as
 * JSON. Read daily by `.github/workflows/ledger-anchor.yml`, which recomputes
 * every digest from the public day texts and anchors them outside the database. */
export const Route=createFileRoute("/api/public/ledger-chain")({
  server:{
    handlers:{
      GET:async()=>{
        const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
        const {publicChains}=await import("@/lib/ledger-digest.server");
        const body=await publicChains(supabaseAdmin);
        return new Response(JSON.stringify(body),{headers:{"content-type":"application/json; charset=utf-8","cache-control":"public, max-age=600"}});
      },
    },
  },
});
