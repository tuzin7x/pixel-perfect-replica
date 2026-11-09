import { createServerFn } from "@tanstack/react-start";

/** Freshness of the shared copy: the per-isolate memo of latestValveRanking (6 h);
 * Valve publishes the standings weekly. */
export const VALVE_RANKING_SHARED_MS = 6 * 60 * 60_000;

/** Server-side fetch prevents browser rate limits; no unofficial scraping.
 * The official file is identical for every visitor, so a cold isolate reuses the
 * copy another isolate downloaded (shared_cache) instead of probing GitHub again
 * (performance review round 2, 2026-11-09). */
export const getValveRanking = createServerFn({method:"GET"})
  .handler(async ()=>{
    const {latestValveRanking}=await import("@/lib/valve-ranking.server");
    const {sharedCached}=await import("@/lib/shared-cache.server");
    return sharedCached("valve-ranking:v1",{ttlMs:VALVE_RANKING_SHARED_MS},latestValveRanking);
  });
