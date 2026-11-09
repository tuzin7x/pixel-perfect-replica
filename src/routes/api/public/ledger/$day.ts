import {createFileRoute} from "@tanstack/react-router";

/** Public, read-only: canonical text of one sealed day of recorded picks, so
 * anyone can recompute its SHA-256 and check it against the published chain.
 * `?v=2` serves the pick chain v2 (each line + SHA-256 of the canonical inputs
 * JSON; auditor review 2026-11-09, round 2), only from its start day. */
export const Route=createFileRoute("/api/public/ledger/$day")({
  server:{
    handlers:{
      GET:async({params,request})=>{
        const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
        const {publicLedgerDayText}=await import("@/lib/ledger-digest.server");
        const v=new URL(request.url).searchParams.get("v");
        if(v!==null&&v!=="1"&&v!=="2")return new Response("Versão inválida (use v=1 ou v=2).",{status:400});
        const text=await publicLedgerDayText(supabaseAdmin,params.day,Date.now(),v==="2"?2:1);
        if(text===null)return new Response("Dia ainda não selado ou inválido.",{status:404});
        return new Response(text,{headers:{"content-type":"text/plain; charset=utf-8","cache-control":"public, max-age=3600"}});
      },
    },
  },
});
