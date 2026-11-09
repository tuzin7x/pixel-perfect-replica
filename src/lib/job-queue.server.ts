/**
 * Applies the heavy-job queue (`engine/job-queue.ts`) to a job that already
 * inserted its own "running" row in `data_sync_logs`. Read-only except for
 * closing the CALLER's own row as `skipped` when it has to yield.
 */
import { HEAVY_JOB_TYPES, HEAVY_LEASE_MS, queueDecision, type JobRow, type QueueDecision } from "@/lib/engine/job-queue";

type Db = any;
export const QUEUE_CHECK_FAILED = "fila: não foi possível conferir os jobs em andamento";

/** Decision for `self` after its insert. A failed read fails CLOSED (yield): an
 * extra run is what saturates the database; the next tick retries. */
export async function heavyQueueCheck(db: Db, self: JobRow, opts: { exclusive?: readonly string[]; now?: number } = {}): Promise<QueueDecision | { run: false; blocker: null; reason: string }> {
  const now = opts.now ?? Date.now();
  const types = [...new Set([...HEAVY_JOB_TYPES, ...(opts.exclusive ?? [])])];
  const { data, error } = await db.from("data_sync_logs").select("id,job_type,started_at,status")
    .eq("status", "running").in("job_type", types)
    .gte("started_at", new Date(now - HEAVY_LEASE_MS).toISOString()).limit(50);
  if (error) return { run: false, blocker: null, reason: QUEUE_CHECK_FAILED };
  return queueDecision(self, (data ?? []) as JobRow[], now, { exclusive: opts.exclusive ?? [] });
}

/** Close the caller's own row as `skipped` (ignored by health streaks and backoff). */
export async function markSkipped(db: Db, jobId: string, reason: string): Promise<void> {
  await db.from("data_sync_logs").update({ status: "skipped", finished_at: new Date().toISOString(), error_message: reason })
    .eq("id", jobId).eq("status", "running");
}

/**
 * Lease for a heavy request that has no log row of its own (the ML dataset
 * read): insert "running", recheck, and either run (call `finish`) or yield.
 */
export async function claimHeavySlot(db: Db, jobType: string, details: Record<string, unknown> = {}): Promise<
  { run: true; finish: (status: "success" | "error", message?: string | null, extra?: Record<string, unknown>) => Promise<void> } |
  { run: false; reason: string }> {
  const startedAt = new Date().toISOString();
  const { data: job, error } = await db.from("data_sync_logs").insert({ source_id: "pandascore", job_type: jobType, status: "running",
    started_at: startedAt, details }).select("id").single();
  if (error || !job) return { run: false, reason: "fila: falha ao registrar a execução" };
  const d = await heavyQueueCheck(db, { id: job.id, job_type: jobType, started_at: startedAt });
  if (!d.run) {
    await markSkipped(db, job.id, d.reason).catch(() => undefined);
    return { run: false, reason: d.reason };
  }
  return {
    run: true,
    finish: async (status, message = null, extra = {}) => {
      await db.from("data_sync_logs").update({ status, finished_at: new Date().toISOString(), error_message: message,
        details: { ...details, ...extra, durationMs: Date.now() - Date.parse(startedAt) } })
        .eq("id", job.id).eq("status", "running");
    },
  };
}
