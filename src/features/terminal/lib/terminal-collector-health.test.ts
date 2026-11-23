import { describe, expect, it } from "vitest";
import {
  COLLECTOR_FRESHNESS_MS,
  collectorHealth,
  elapsedLabel,
} from "./terminal-collector-health";

const now = Date.parse("2026-11-22T12:00:00.000Z");
const fresh = (status: string, ageMs = 60_000) => ({
  status,
  created_at: new Date(now - ageMs - 5_000).toISOString(),
  completed_at: new Date(now - ageMs).toISOString(),
});

describe("collector health never fabricates live status", () => {
  it("recognizes a recent completed collection", () => {
    expect(collectorHealth(fresh("success"), now).level).toBe("live");
  });
  it("rejects stale successes and historical data", () => {
    expect(collectorHealth(fresh("success", COLLECTOR_FRESHNESS_MS + 1), now).level)
      .toBe("stale");
  });
  it("does not call failed/partial/deferred/interrupted runs LIVE", () => {
    for (const status of ["partial", "error", "deferred", "interrupted"]) {
      expect(collectorHealth(fresh(status), now).level).toBe("degraded");
    }
  });
  it("distinguishes a running job from a completed job", () => {
    const running = { status: "running", created_at: new Date(now - 5_000).toISOString() };
    expect(collectorHealth(running, now).level).toBe("running");
    expect(collectorHealth({ ...running, created_at: new Date(now - 100_000).toISOString() }, now).level).toBe("degraded");
  });
  it("never claims LIVE when there is no record, invalid time, or a future clock", () => {
    expect(collectorHealth(null, now).level).toBe("unknown");
    expect(collectorHealth({ status: "success", completed_at: "bad-date" }, now).level).toBe("unknown");
    expect(collectorHealth(fresh("success", -100_000), now).level).toBe("unknown");
  });
  it("labels the last event age without mistaking its timestamp for ingestion time", () => {
    expect(elapsedLabel(new Date(now - 12_000).toISOString(), now)).toBe("há 12s");
    expect(elapsedLabel(new Date(now - 65_000).toISOString(), now)).toBe("há 1min");
    expect(elapsedLabel(null, now)).toBe("indisponível");
  });
});
