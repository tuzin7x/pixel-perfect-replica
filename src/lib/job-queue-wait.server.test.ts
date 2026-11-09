import { describe, expect, it } from "vitest";
import { heavyQueueCheck } from "./job-queue.server";

const FEED = ["scheduled_live", "scheduled_full", "scheduled_history", "scheduled_history_2026", "scheduled_history_cs2", "scheduled_rosters"];

/** Fake `data_sync_logs` reader: running rows as they were at the read instant. */
function fakeDb(rowsAt: (now: number) => unknown[], clock: () => number) {
  let reads = 0;
  return {
    get reads() { return reads; },
    from: () => {
      const q: any = {
        select: () => q, eq: () => q, in: () => q, gte: () => q,
        limit: async () => { reads++; return { data: rowsAt(clock()), error: null }; },
      };
      return q;
    },
  };
}

describe("heavyQueueCheck waits for a short research run (real 18:52 UTC sequence)", () => {
  // data_sync_logs 2026-11-09: research 18:52:00.327 -> 18:52:02.158 (success);
  // scheduled_rosters 18:52:01.155 -> skipped "fila: pesquisa em andamento".
  const research = { id: "res", job_type: "scheduled_research", started_at: "2026-11-09T18:52:00.327Z", status: "running" };
  const rosters = { id: "ros", job_type: "scheduled_rosters", started_at: "2026-11-09T18:52:01.155Z", status: "running" };
  const researchEnd = Date.parse("2026-11-09T18:52:02.158Z");

  it("runs after the research row closes instead of yielding", async () => {
    let t = Date.parse("2026-11-09T18:52:01.200Z");
    const clock = () => t;
    const db = fakeDb((now) => (now < researchEnd ? [research, rosters] : [rosters]), clock);
    const d = await heavyQueueCheck(db, rosters, { exclusive: FEED, now: t, maxWaitMs: 9_000, clock, sleep: async (ms) => { t += ms; } });
    expect(d).toEqual({ run: true });
    expect(db.reads).toBe(2);
  });

  it("still yields after the bounded wait when research does not finish", async () => {
    let t = Date.parse("2026-11-09T18:52:01.200Z");
    const clock = () => t;
    const start = t;
    const db = fakeDb(() => [research, rosters], clock);
    const d = await heavyQueueCheck(db, rosters, { exclusive: FEED, now: t, maxWaitMs: 9_000, clock, sleep: async (ms) => { t += ms; } });
    expect(d.run).toBe(false);
    if (!d.run) expect(d.reason).toBe("fila: pesquisa em andamento");
    expect(t - start).toBeLessThanOrEqual(9_000);
  });

  it("does not wait behind a settlement, and without maxWaitMs keeps the old immediate yield", async () => {
    let t = Date.parse("2026-11-09T18:52:01.200Z");
    const clock = () => t;
    const settle = { ...research, id: "set", job_type: "scheduled_settlement" };
    const db = fakeDb(() => [settle, rosters], clock);
    const d = await heavyQueueCheck(db, rosters, { exclusive: FEED, now: t, maxWaitMs: 9_000, clock, sleep: async (ms) => { t += ms; } });
    expect(d.run).toBe(false);
    expect(db.reads).toBe(1);
    const db2 = fakeDb((now) => (now < researchEnd ? [research, rosters] : [rosters]), clock);
    expect((await heavyQueueCheck(db2, rosters, { exclusive: FEED, now: t, clock, sleep: async (ms) => { t += ms; } })).run).toBe(false);
    expect(db2.reads).toBe(1);
  });
});
