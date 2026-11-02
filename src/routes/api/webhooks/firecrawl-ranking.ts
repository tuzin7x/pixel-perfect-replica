import { createFileRoute } from "@tanstack/react-router";
import { verifyFirecrawlSignature } from "@/lib/firecrawl-ranking.server";

/** Signed Firecrawl /monitor endpoint. Never accepts unauthenticated rankings. */
export const Route = createFileRoute("/api/webhooks/firecrawl-ranking")({
  server: {
    handlers: {
      POST: async ({request}) => {
        const type=request.headers.get("content-type")??"";
        if(!type.includes("application/json")) return Response.json({error:"Invalid content type"},{status:415});
        const raw=await request.text();
        if(raw.length>2_000_000) return Response.json({error:"Payload too large"},{status:413});
        const secret=process.env["FIRECRAWL_WEBHOOK_SECRET"];
        if(!verifyFirecrawlSignature(raw,request.headers.get("x-firecrawl-signature"),secret))
          return Response.json({error:"Unauthorized"},{status:401});
        let event:unknown;
        try { event=JSON.parse(raw); } catch { return Response.json({error:"Invalid JSON"},{status:400}); }
        if(!event || typeof event!=="object" || Array.isArray(event))
          return Response.json({error:"Invalid event"},{status:400});
        const e=event as Record<string,unknown>;
        if(e.type!=="monitor.page" || !Array.isArray(e.data))
          return Response.json({status:"ignored",reason:"not_a_page_event"});
        if(e.data.length>20)return Response.json({error:"Too many pages"},{status:400});
        try{
          const {persistRankedPage}=await import("@/lib/firecrawl-ranking.server");
          let saved=0,skipped=0;
          for(const page of e.data){
            const p=page&&typeof page==="object"&&!Array.isArray(page)
              ?page as Record<string,unknown>:null;
            const outcome=await persistRankedPage(p,p?.checkId??e.id,p?.monitorId);
            if(outcome==="saved")saved++;
            else skipped++;
          }
          return Response.json({status:"received",saved,skipped});
        }catch{
          // Firecrawl retries transient failures. No raw payload or secrets in errors.
          return Response.json({error:"Could not persist rankings"},{status:503});
        }
      },
    },
  },
});
