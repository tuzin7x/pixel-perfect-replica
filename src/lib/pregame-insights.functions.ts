import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";

/**
 * Authenticated pregame dossier. The historical sample is assembled from
 * already-imported 2026 results in the CS2 database, including matches which
 * finished minutes ago. NEVER call a paid match API for each page impression.
 * Returned output is small (one explanation per requested upcoming fixture).
 */
export const getPregameInsights=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .validator((input:{matchIds:string[];includeNews?:boolean})=>{
    const ids=input?.matchIds;
    if(!Array.isArray(ids)||ids.length>60||
      ids.some(id=>typeof id!=="string"||
        !/^[0-9a-f]{8}-[0-9a-f-]{27,36}$/i.test(id))) {
      throw new Error("Lista de confrontos inválida.");
    }
    return {matchIds:[...new Set(ids)],includeNews:input.includeNews===true&&ids.length===1};
  })
  .handler(async({context,data}):Promise<InsightsResult>=>{
    const {computePregameInsights}=await import("@/lib/pregame-insights.server");
    // Shared short-lived cache: every signed-in user sees the same board, and the
    // dossier only reads signed-in-readable tables (admin-only plumbing is read
    // with the service role, identical for everyone), so one computation per
    // id-set per minute serves all viewers. News requests are never cached.
    if(data.includeNews)return computePregameInsights(context.supabase,data);
    const key=[...data.matchIds].sort().join(",");
    const hit=INSIGHT_CACHE.get(key);
    if(hit&&Date.now()-hit.at<INSIGHT_CACHE_MS)return hit.value;
    const pending=INSIGHT_INFLIGHT.get(key);
    if(pending)return pending;
    const run=(async()=>{
      // Second level shared by every worker isolate (performance review 2026-11-09):
      // the in-memory map only helps the isolate that computed it.
      const edge=await edgeCacheGet(key);
      if(edge)return edge;
      const value=await computePregameInsights(context.supabase,data);
      await edgeCachePut(key,value);
      return value;
    })().then(value=>{
      INSIGHT_CACHE.set(key,{at:Date.now(),value});
      if(INSIGHT_CACHE.size>200){const oldest=[...INSIGHT_CACHE].sort((a,b)=>a[1].at-b[1].at)[0];if(oldest)INSIGHT_CACHE.delete(oldest[0]);}
      return value;
    }).finally(()=>INSIGHT_INFLIGHT.delete(key));
    INSIGHT_INFLIGHT.set(key,run);
    return run;
  });

const INSIGHT_CACHE_MS=60_000;
type InsightsResult=Awaited<ReturnType<typeof import("@/lib/pregame-insights.server").computePregameInsights>>;
const INSIGHT_CACHE=new Map<string,{at:number;value:InsightsResult}>();
const INSIGHT_INFLIGHT=new Map<string,Promise<InsightsResult>>();

/** Workers Cache API (`caches.default`), 60 s, keyed by a hash of the id set.
 * Not reachable from outside; best effort: any failure falls back to computing. */
async function edgeCacheRequest(key:string):Promise<Request|null>{
  const c=(globalThis as any).caches?.default;
  if(!c||!globalThis.crypto?.subtle)return null;
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode("pregame-insights:v1:"+key));
  const hex=[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,"0")).join("");
  return new Request("https://7x-cache.internal/pregame-insights/v1/"+hex);
}
async function edgeCacheGet(key:string):Promise<InsightsResult|null>{
  try{
    const req=await edgeCacheRequest(key);if(!req)return null;
    const res=await (globalThis as any).caches.default.match(req);
    return res?(await res.json()) as InsightsResult:null;
  }catch{return null;}
}
/** Pure: JSON body of a dossier, or null when JSON would change it (non-finite numbers, Map/Set). */
export function cacheableJson(value:unknown):string|null{
  let ok=true;
  const body=JSON.stringify(value,(_k,v)=>{
    if(typeof v==="number"&&!Number.isFinite(v))ok=false;
    if(v instanceof Map||v instanceof Set)ok=false;
    return v;
  });
  return ok&&body!==undefined?body:null;
}
async function edgeCachePut(key:string,value:InsightsResult):Promise<void>{
  try{
    const req=await edgeCacheRequest(key);if(!req)return;
    const body=cacheableJson(value);if(body===null)return;
    await (globalThis as any).caches.default.put(req,new Response(body,{headers:{"content-type":"application/json","cache-control":"max-age="+INSIGHT_CACHE_MS/1000}}));
  }catch{/* best effort */}
}
