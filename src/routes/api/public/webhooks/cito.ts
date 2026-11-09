import {createFileRoute} from "@tanstack/react-router";
import {
  CITO_ATTEMPT_HEADER,CITO_SIGNATURE_HEADER,CITO_WEBHOOK_MAX_BYTES,citoSignatureValid,deliveryAttempt,parseCitoWebhook,
} from "@/lib/cito-webhook";
import {createRateLimiter} from "@/lib/faceit-webhook";
import {parseCitoProFlag} from "@/lib/engine/cito-pro";
import {readWebhookBody,WebhookBodyError} from "@/lib/webhook-body";

const allow=createRateLimiter(600,60_000);
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
const notAllowed=()=>new Response(null,{status:405,headers:{Allow:"POST"}});

/**
 * CitoAPI webhooks (https://citoapi.com/docs/webhooks/). Off unless CITO_PRO_ENABLED.
 * Auth = X-Cito-Signature, hex HMAC-SHA256 of the raw bytes with CITO_WEBHOOK_SECRET,
 * compared in constant time; replay window on the SIGNED body timestamp; idempotency
 * by the Cito event id (unique). The receipt is stored before the 202 (Cito never
 * retries a 2xx), linking runs in waitUntil. Logs carry metadata only.
 * Status codes: 2xx stops Cito's retries; 401/400 are permanent; 503 is retried.
 */
export const Route=createFileRoute("/api/public/webhooks/cito")({
  server:{
    handlers:{
      GET:async()=>notAllowed(),PUT:async()=>notAllowed(),
      PATCH:async()=>notAllowed(),DELETE:async()=>notAllowed(),
      POST:async({request})=>{
        if(!parseCitoProFlag(process.env["CITO_PRO_ENABLED"]))return json({error:"Webhook not enabled"},503);
        const secret=process.env["CITO_WEBHOOK_SECRET"]?.trim();
        if(!secret||secret.length<16)return json({error:"Webhook not configured"},503);
        const signature=request.headers.get(CITO_SIGNATURE_HEADER);
        // Cheap header check first: unsigned traffic never makes us read a body.
        if(!signature||!/^[0-9a-fA-F]{64}$/.test(signature.trim()))return json({error:"Unauthorized"},401);
        if(!allow())return json({error:"Too many requests"},429);
        let raw:string;
        try{raw=await readWebhookBody(request,CITO_WEBHOOK_MAX_BYTES);}
        catch(error){
          if(error instanceof WebhookBodyError)return json({error:error.message},error.status);
          throw error;
        }
        if(!citoSignatureValid(raw,signature,secret))return json({error:"Unauthorized"},401);
        let body:unknown;
        try{body=JSON.parse(raw);}catch{return json({error:"Invalid JSON"},400);}
        const parsed=parseCitoWebhook(body);
        if(!parsed.ok)return json({error:"Invalid event",reason:parsed.reason},400);
        const ev=parsed.value;
        // Signed but outside what we store (live ticks, other games): acknowledge so Cito does not retry.
        if(!ev.stored)return json({status:"ignored"});
        try{
          const {recordCitoWebhook,processCitoWebhook}=await import("@/lib/cito-webhook.server");
          const result=await recordCitoWebhook(ev,deliveryAttempt(request.headers.get(CITO_ATTEMPT_HEADER)));
          console.info("cito_webhook",JSON.stringify({event:ev.event,status:result.status,test:ev.isTest}));
          if(result.status==="duplicate")return json({status:"duplicate"});
          const work=processCitoWebhook(result.rowId,ev).catch(()=>"error");
          const {currentWaitUntil}=await import("@/lib/worker-context");
          const waitUntil=currentWaitUntil(request);
          if(waitUntil)waitUntil(work);else await work;
          return json({status:"accepted"},202);
        }catch(error){
          const code=error instanceof Error&&error.message==="not_migrated"?"not_migrated":"store_failed";
          console.warn("cito_webhook",JSON.stringify({event:ev.event,status:code}));
          return json({error:"Temporary failure"},503);
        }
      },
    },
  },
});
