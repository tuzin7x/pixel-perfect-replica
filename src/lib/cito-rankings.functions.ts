import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/lib/approved-auth";

/** Authenticated read, not a raw third-party data feed. */
export const getCitoRankings=createServerFn({method:"GET"})
  .middleware([requireSupabaseAuth])
  .handler(async()=>{
    const {readCitoRankings}=await import("@/lib/cito-rankings.server");
    return readCitoRankings();
  });
