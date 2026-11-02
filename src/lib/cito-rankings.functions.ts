import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";

/** Authenticated read, not a raw third-party data feed. */
export const getCitoRankings=createServerFn({method:"GET"})
  .middleware([requireSupabaseAuth])
  .handler(async()=>{
    const {readCitoRankings}=await import("@/lib/cito-rankings.server");
    return readCitoRankings();
  });
