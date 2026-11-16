import { describe, expect, it } from "vitest";
import { LIVE_ENRICHMENT_RESERVE_MS, RECORD_MIN_LEFT_MS, liveEnrichmentDeadline } from "./scheduled-sync.server";

/** 2026-11-16: the live job's display-only Liquipedia map step ran until 2 s before the deadline and pushed the
 * final settlement + pick recording to the next run 27 times in 24 h. It must leave the reconciler its time. */
describe("live job: map enrichment never eats the settlement / pick-recording time", () => {
  const now = Date.parse("2026-11-16T12:00:00Z");
  it("stops early enough to leave the reconciler its minimum time plus a margin", () => {
    const deadline = now + 25_000;
    const end = liveEnrichmentDeadline(deadline, now)!;
    expect(end).toBe(deadline - LIVE_ENRICHMENT_RESERVE_MS);
    expect(deadline - end).toBeGreaterThan(RECORD_MIN_LEFT_MS);
  });
  it("is skipped when it would not get 6 s of its own, or without a budget", () => {
    expect(liveEnrichmentDeadline(now + 15_000, now)).toBeNull();
    expect(liveEnrichmentDeadline(null, now)).toBeNull();
  });
});
