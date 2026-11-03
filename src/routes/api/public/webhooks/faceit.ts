import {createFileRoute} from "@tanstack/react-router";
import {
  FACEIT_WEBHOOK_HEADER,FACEIT_WEBHOOK_MAX_BYTES,createRateLimiter,parseFaceitEvent,tokenMatches,
} from "@/lib/faceit-webhook";

const allow=createRateLimiter(120,60_000);
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
const notAllowed=()=>new Response(null,{status:405,headers:{Allow:"POST"}});

/**
 * FACEIT organizer webhooks. Auth = custom header compared in constant time
 * against FACEIT_WEBHOOK_TOKEN. Logs carry metadata only, never secrets/body.
 */
export const Route=createFileRoute("/api/public/webhooks/faceit")({
  server:{
    handlers:{
      GET:async()=>notAllowed(),PUT:async()=>notAllowed(),
      PATCH:async()=>notAllowed(),DELETE:async()=>notAllowed(),
      POST:async({request})=>{
        if(!allow())return json({error:"Too many requests"},429);
        const expected=process.env["FACEIT_WEBHOOK_TOKEN"];
        if(!expected||expected.length<32)return json({error:"Webhook not configured"},503);
        if(!tokenMatches(request.headers.get(FACEIT_WEBHOOK_HEADER),expected))
          return json({error:"Unauthorized"},401);
        if(!(request.headers.get("content-type")??"").toLowerCase().includes("application/json"))
          return json({error:"Invalid content type"},415);
        const len=Number(request.headers.get("content-length")??"0");
        if(len>FACEIT_WEBHOOK_MAX_BYTES)return json({error:"Payload too large"},413);
        const raw=await request.text();
        if(raw.length>FACEIT_WEBHOOK_MAX_BYTES)return json({error:"Payload too large"},413);
        let body:unknown;
        try{body=JSON.parse(raw);}catch{return json({error:"Invalid JSON"},400);}
        const parsed=parseFaceitEvent(body);
        if(!parsed.ok){
          // Unsubscribed extra events are acknowledged so FACEIT stops retrying.
          if(parsed.reason==="unsupported_event"||parsed.reason==="stale")
            return json({status:"ignored",reason:parsed.reason});
          return json({error:"Invalid event",reason:parsed.reason},400);
        }
        try{
          const {handleFaceitEvent}=await import("@/lib/faceit-webhook.server");
          const status=await handleFaceitEvent(parsed.value);
          console.info("faceit_webhook",JSON.stringify({event:parsed.value.event,status}));
          return json({status},status==="duplicate"?200:202);
        }catch{
          console.warn("faceit_webhook",JSON.stringify({event:parsed.value.event,status:"store_failed"}));
          return json({error:"Temporary failure"},503);
        }
      },
    },
  },
});
