import { describe, expect, it } from "vitest";
import { collectorLatencyByLane } from "./wallet-incremental-cloud.server";

type TraceRow = Parameters<typeof collectorLatencyByLane>[0][number];
function trace(lane: "head" | "history" | "unknown", seconds: number): TraceRow {
  const observed = Date.parse("2026-11-22T19:00:00.000Z");
  return {
    eventAt: new Date(observed - seconds * 1000).toISOString(),
    observedAt: new Date(observed).toISOString(),
    ingestedAt: new Date(observed + 500).toISOString(),
    processedAt: new Date(observed + 750).toISOString(),
    lane,
    hash: "hash", fillKey: "key", tradeId: "trade",
    outcome: "processing_pending", alertIds: [],
    inserted: true, crossPageHistory: "not_applicable",
  };
}

describe("Fixers independent latency measurements", () => {
  it("separates fresh-head delay from historic backfill delay", () => {
    const result = collectorLatencyByLane([
      trace("head", 2), trace("history", 2207), trace("head", 3),
    ]);
    expect(result.headSourceMs).toEqual({ n: 2, p50: 2000, p95: 3000 });
    expect(result.historySourceMs).toEqual({ n: 1, p50: 2_207_000, p95: 2_207_000 });
    expect(result.sourceMs.n).toBe(3);
    expect(result.ingestionMs.p50).toBe(500);
    expect(result.processingMs.p50).toBe(250);
  });
  it("keeps recent latency unknown when only historical pages were observed", () => {
    const result = collectorLatencyByLane([trace("history", 2207)]);
    expect(result.headSourceMs).toEqual({ n: 0, p50: null, p95: null });
    expect(result.historySourceMs.p50).toBe(2_207_000);
  });
  it("excludes invalid timestamps instead of showing negative latency", () => {
    const malformed = trace("head", 3);
    malformed.eventAt = "invalid";
    const result = collectorLatencyByLane([malformed]);
    expect(result.headSourceMs).toEqual({ n: 0, p50: null, p95: null });
  });
});
