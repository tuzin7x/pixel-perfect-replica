import { createServerFn } from "@tanstack/react-start";

/** Server-side fetch prevents browser rate limits; no unofficial scraping. */
export const getValveRanking = createServerFn({method:"GET"})
  .handler(async ()=>{
    const {latestValveRanking}=await import("@/lib/valve-ranking.server");
    return latestValveRanking();
  });
