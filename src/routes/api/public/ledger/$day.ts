import {createFileRoute} from "@tanstack/react-router";

/** Public, read-only: canonical text of one sealed day of recorded picks, so
 * anyone can recompute its SHA-256 and check it against the published chain. */
export const Route=createFileRoute("/api/public/ledger/$day")({
  server:{
    handlers:{
      GET:async({params})=>{
        const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
        const {publicLedgerDayText}=await import("@/lib/ledger-digest.server");
        const text=await publicLedgerDayText(supabaseAdmin,params.day);
        if(text===null)return new Response("Dia ainda não selado ou inválido.",{status:404});
        return new Response(text,{headers:{"content-type":"text/plain; charset=utf-8","cache-control":"public, max-age=3600"}});
      },
    },
  },
});
