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
  .handler(async({context,data})=>{
    const {computePregameInsights}=await import("@/lib/pregame-insights.server");
    return computePregameInsights(context.supabase,data);
  });
