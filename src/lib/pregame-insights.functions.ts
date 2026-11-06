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
    const run=computePregameInsights(context.supabase,data).then(value=>{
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
