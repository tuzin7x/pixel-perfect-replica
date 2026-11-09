import { describe, expect, it } from "vitest";
import { QUEUE_WAIT_MAX_MS, queueDecision, queueWaitBudgetMs, queueWaitWorthy, type JobRow } from "./job-queue";

const FEED = ["scheduled_live", "scheduled_full", "scheduled_history", "scheduled_history_2026", "scheduled_history_cs2", "scheduled_rosters"];
const r = (id: string, job_type: string, started_at: string): JobRow => ({ id, job_type, started_at, status: "running" });

// Real rows of data_sync_logs, 2026-11-09 (bug hunt): research every 5 min at
// :x2/:x7 (2-3 s), managed rosters slot at :07/:22/:37/:52, ~0.1-0.8 s later.
const COLLISIONS = [
  ["2026-11-09T18:52:00.327Z", "2026-11-09T18:52:01.155Z"],
  ["2026-11-09T18:37:00.366Z", "2026-11-09T18:37:00.526Z"],
  ["2026-11-09T18:07:00.322Z", "2026-11-09T18:07:00.473Z"],
  ["2026-11-09T17:52:00.433Z", "2026-11-09T17:52:00.865Z"],
  ["2026-11-09T17:22:02.652Z", "2026-11-09T17:22:02.779Z"],
  ["2026-11-09T17:07:00.817Z", "2026-11-09T17:07:00.965Z"],
  ["2026-11-09T16:37:00.342Z", "2026-11-09T16:37:00.515Z"],
] as const;

describe("queue wait for a short higher-priority job", () => {
  it("every real rosters slot of 16:37-18:52 lost to research and may wait instead of yielding", () => {
    for (const [research, rosters] of COLLISIONS) {
      const me = r("me", "scheduled_rosters", rosters);
      const rows = [r("res", "scheduled_research", research), me];
      const now = Date.parse(rosters) + 50;
      const d = queueDecision(me, rows, now, { exclusive: FEED });
      expect(d.run).toBe(false);
      if (!d.run) expect(d.reason).toBe("fila: pesquisa em andamento");
      expect(queueWaitWorthy(me, rows, now, { exclusive: FEED })).toBe(true);
    }
  });

  it("never waits behind settlement, a full sync, a same-priority job or the feed group", () => {
    const t = "2026-11-09T18:52:01.155Z", now = Date.parse(t) + 50;
    const me = r("me", "scheduled_rosters", t);
    const before = "2026-11-09T18:52:00.300Z";
    for (const other of ["scheduled_settlement", "scheduled_full", "ml_dataset", "scheduled_history_cs2", "scheduled_live"])
      expect(queueWaitWorthy(me, [r("o", other, before), me], now, { exclusive: FEED })).toBe(false);
    // Research AND settlement running: settlement is not short, so no wait.
    expect(queueWaitWorthy(me, [r("res", "scheduled_research", before), r("s", "scheduled_settlement", before), me], now, { exclusive: FEED })).toBe(false);
    // Not blocked at all: nothing to wait for.
    expect(queueWaitWorthy(me, [me], now, { exclusive: FEED })).toBe(false);
    // Research itself never waits (nothing short ranks above it).
    const res = r("res2", "scheduled_research", t);
    expect(queueWaitWorthy(res, [r("res", "scheduled_research", before), res], now)).toBe(false);
  });

  it("the wait fits the job's own budget and inline callers (no deadline) never wait", () => {
    const now = 1_000_000;
    expect(queueWaitBudgetMs(null, now)).toBe(0);
    expect(queueWaitBudgetMs(now + 22_000, now)).toBe(QUEUE_WAIT_MAX_MS);
    expect(queueWaitBudgetMs(now + 21_000, now)).toBe(9_000);
    expect(queueWaitBudgetMs(now + 5_000, now)).toBe(0);
  });
});
