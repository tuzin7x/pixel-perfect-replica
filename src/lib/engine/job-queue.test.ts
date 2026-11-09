import { describe, expect, it } from "vitest";
import { HEAVY_LEASE_MS, queueDecision, type JobRow } from "./job-queue";

const now = Date.parse("2026-11-09T16:00:00Z");
const at = (secAgo: number) => new Date(now - secAgo * 1000).toISOString();
const row = (id: string, job_type: string, secAgo: number, status = "running"): JobRow => ({ id, job_type, started_at: at(secAgo), status });
const FEED = ["scheduled_live", "scheduled_full", "scheduled_history", "scheduled_history_2026", "scheduled_history_cs2", "scheduled_rosters"];

describe("heavy-job queue", () => {
  it("runs alone", () => {
    const me = row("r1", "scheduled_research", 0);
    expect(queueDecision(me, [me], now)).toEqual({ run: true });
  });

  it("research, archives and ML yield to a running settlement, with the queue reason", () => {
    const settle = row("s1", "scheduled_settlement", 5);
    for (const t of ["scheduled_research", "scheduled_history_cs2", "ml_dataset", "scheduled_rosters", "scheduled_full"]) {
      const me = row("me", t, 0);
      const d = queueDecision(me, [settle, me], now);
      expect(d.run).toBe(false);
      if (!d.run) expect(d.reason).toBe("fila: liquidação em andamento");
    }
  });

  it("settlement never yields to another job type, even an older one", () => {
    const me = row("me", "scheduled_settlement", 0);
    const others = ["scheduled_full", "scheduled_research", "ml_dataset", "scheduled_history_2026"].map((t, i) => row("o" + i, t, 30));
    expect(queueDecision(me, [...others, me], now)).toEqual({ run: true });
  });

  it("a higher-priority job runs although a lower one started first (the lower one yields on its recheck)", () => {
    const research = row("r1", "scheduled_research", 10);
    const full = row("f1", "scheduled_full", 0);
    expect(queueDecision(full, [research, full], now).run).toBe(true);
    const d = queueDecision(research, [research, full], now);
    expect(d.run).toBe(false);
    if (!d.run) expect(d.reason).toBe("fila: sincronização completa em andamento");
  });

  it("same priority: the oldest wins, ties broken by id, so exactly one of two simultaneous arrivals runs", () => {
    const a = row("a", "ml_dataset", 3), b = row("b", "scheduled_history_cs2", 3);
    const da = queueDecision(a, [a, b], now), db = queueDecision(b, [a, b], now);
    expect([da.run, db.run].filter(Boolean)).toHaveLength(1);
    expect(da.run).toBe(true);
  });

  it("duplicates of the same job (GitHub + managed): only the oldest runs", () => {
    const first = row("x2", "scheduled_research", 2), second = row("x1", "scheduled_research", 1);
    expect(queueDecision(first, [first, second], now).run).toBe(true);
    expect(queueDecision(second, [first, second], now).run).toBe(false);
  });

  it("ignores finished, foreign and dead rows (older than the 3-min worker lease)", () => {
    const me = row("me", "scheduled_research", 0);
    const rows = [
      row("done", "scheduled_settlement", 10, "success"),
      row("dead", "scheduled_settlement", HEAVY_LEASE_MS / 1000 + 5),
      row("light", "faceit_auto_verify_job", 10),
      row("live", "scheduled_live", 10),
      me,
    ];
    expect(queueDecision(me, rows, now)).toEqual({ run: true });
  });

  it("the live sync is not heavy: only the feed group (oldest first) can hold it back", () => {
    const live = row("l1", "scheduled_live", 0);
    expect(queueDecision(live, [row("s", "scheduled_settlement", 5), row("r", "scheduled_research", 5), live], now, { exclusive: FEED }).run).toBe(true);
    const older = row("l0", "scheduled_live", 4);
    const d = queueDecision(live, [older, live], now, { exclusive: FEED });
    expect(d.run).toBe(false);
    if (!d.run) expect(d.reason).toBe("fila: sincronização ao vivo em andamento");
  });

  it("an older feed job blocks a full sync even if it is not heavy; a newer one does not", () => {
    const full = row("f", "scheduled_full", 2);
    expect(queueDecision(full, [row("l", "scheduled_live", 5), full], now, { exclusive: FEED }).run).toBe(false);
    expect(queueDecision(full, [row("l", "scheduled_live", 1), full], now, { exclusive: FEED }).run).toBe(true);
  });
});
