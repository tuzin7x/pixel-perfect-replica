import {createFileRoute} from "@tanstack/react-router";
import {verifyFirecrawlSignature} from "@/lib/firecrawl-ranking.server";
import {readWebhookBody,WebhookBodyError} from "@/lib/webhook-body";

/**
 * This route accepts only signed monitor POSTs.
 * A successfully received monitor notification is not a validated ranking.
 */
export const Route=createFileRoute("/api/webhooks/firecrawl-ranking")({
  server:{
    handlers:{
      GET:async()=>Response.json({
        status:"ready",accepts:"POST",note:"Envie apenas eventos assinados pelo Firecrawl.",
      },{headers:{"Cache-Control":"no-store"}}),
      POST:async({request})=>{
        if(!(request.headers.get("content-type")??"").includes("application/json"))
          return Response.json({error:"Invalid content type"},{status:415});
        let raw:string;
        try{raw=await readWebhookBody(request,2_000_000);}
        catch(error){
          if(error instanceof WebhookBodyError)
            return Response.json({error:error.message},{status:error.status});
          throw error;
        }
        if(!verifyFirecrawlSignature(raw,request.headers.get("x-firecrawl-signature"),
          process.env["FIRECRAWL_WEBHOOK_SECRET"]))
          return Response.json({error:"Unauthorized"},{status:401});
        let event:unknown;
        try{event=JSON.parse(raw);}catch{
          return Response.json({error:"Invalid JSON"},{status:400});
        }
        if(!event||typeof event!=="object"||Array.isArray(event))
          return Response.json({error:"Invalid event"},{status:400});
        const e=event as Record<string,unknown>;
        if(e.type!=="monitor.page"&&e.type!=="monitor.check.completed")
          return Response.json({status:"ignored",reason:"unrecognized_event"});
        try{
          const {recordVerifiedFirecrawlWebhook,persistRankedPage}=
            await import("@/lib/firecrawl-ranking.server");
          const recorded=await recordVerifiedFirecrawlWebhook(raw,e);
          if(!recorded)return Response.json({status:"ignored",reason:"monitor_mismatch"});
          if(e.type==="monitor.check.completed")
            return Response.json({status:"verified",event:"monitor.check.completed"});
          if(!Array.isArray(e.data)||e.data.length>20)
            return Response.json({status:"verified",saved:0,reason:"no_valid_page_data"});
          let saved=0,skipped=0;
          for(const page of e.data) {
            const p=page&&typeof page==="object"&&!Array.isArray(page)
              ?page as Record<string,unknown>:null;
            // Monitor notifications usually contain diffs, not a complete
            // ranking snapshot. Never infer teams from an incremental diff.
            const monitorId=p?.monitorId??e.monitorId;
            const result=await persistRankedPage(p,p?.checkId??e.id,monitorId);
            if(result==="saved")saved++;
            else skipped++;
          }
          return Response.json({status:"verified",event:"monitor.page",saved,skipped});
        }catch{
          // Firecrawl retries temporary errors. No body/secret in response.
          return Response.json({error:"Webhook processing failed"},{status:503});
        }
      },
    },
  },
});
