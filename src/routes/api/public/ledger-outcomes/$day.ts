import {createFileRoute} from "@tanstack/react-router";

/** Public, read-only: canonical text of one sealed day of RESULTS (picks settled
 * that UTC day), so anyone can recompute its SHA-256 against the result chain. */
export const Route=createFileRoute("/api/public/ledger-outcomes/$day")({
  server:{
    handlers:{
      GET:async({params})=>{
        const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
        const {publicOutcomeDayText}=await import("@/lib/ledger-digest.server");
        const text=await publicOutcomeDayText(supabaseAdmin,params.day);
        if(text===null)return new Response("Dia ainda não selado ou inválido.",{status:404});
        return new Response(text,{headers:{"content-type":"text/plain; charset=utf-8","cache-control":"public, max-age=3600"}});
      },
    },
  },
});
