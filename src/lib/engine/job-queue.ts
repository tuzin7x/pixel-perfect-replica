/**
 * Global queue of HEAVY jobs (DB incident 2026-11-09: Tiny instance, 60
 * connections, `select 1` timing out). Pure rules; `job-queue.server.ts`
 * reads the running rows of `data_sync_logs` and applies them.
 *
 * Every job keeps its own lease; this adds one shared rule on top, decided
 * AFTER the job inserted its own "running" row (insert-then-recheck, like the
 * settlement lease), so two simultaneous arrivals can never both decide to run:
 *  - a heavy job yields to any running heavy job of HIGHER priority, and to an
 *    OLDER one of the same priority (oldest started_at, then smallest id, wins);
 *  - a heavy job never yields to a lower-priority one (that one yields when it
 *    rechecks, or is already running and finishes; workers die after ~30 s);
 *  - an optional exclusive group (the PandaScore feed jobs) is serialised
 *    oldest-first regardless of priority, which also blocks GitHub + managed
 *    duplicates of the same sync arriving at the same moment.
 * Settlement has the top priority and never yields to another type; the live
 * sync is not heavy (only the feed group applies to it), so neither can be
 * stuck behind a long archive, research or ML read.
 */
export const HEAVY_JOB_PRIORITY: Readonly<Record<string, number>> = {
  scheduled_settlement: 40,
  scheduled_full: 30,
  scheduled_research: 20,
  scheduled_rosters: 10,
  scheduled_history: 10,
  scheduled_history_2026: 10,
  scheduled_history_cs2: 10,
  ml_dataset: 10,
  // Automatic agents (GitHub): FACEIT identity checks, roster backfill, data agents.
  faceit_auto_verify_job: 10,
  roster_backfill_job: 10,
  model_agents: 10,
};
export const HEAVY_JOB_TYPES = Object.keys(HEAVY_JOB_PRIORITY);
/** Worker-bound runs cannot outlive ~30 s; a "running" row older than this lost its worker. */
export const HEAVY_LEASE_MS = 3 * 60_000;

export const JOB_LABEL: Readonly<Record<string, string>> = {
  scheduled_settlement: "liquidação",
  scheduled_full: "sincronização completa",
  scheduled_research: "pesquisa",
  scheduled_rosters: "elencos",
  scheduled_history: "arquivo histórico diário",
  scheduled_history_2026: "arquivo 2026",
  scheduled_history_cs2: "arquivo era CS2",
  ml_dataset: "dataset de ML",
  faceit_auto_verify_job: "verificação FACEIT",
  roster_backfill_job: "importação de elencos",
  model_agents: "agentes de dados",
  scheduled_live: "sincronização ao vivo",
};

export type JobRow = { id: string; job_type: string; started_at: string; status?: string | null };
export type QueueDecision = { run: true } | { run: false; blocker: JobRow; reason: string };

export const isHeavyJob = (jobType: string): boolean => jobType in HEAVY_JOB_PRIORITY;
const prio = (jobType: string) => HEAVY_JOB_PRIORITY[jobType] ?? 0;

/** Strict "a started before b" (ties: smaller id first). */
export function startedBefore(a: JobRow, b: JobRow): boolean {
  const ta = Date.parse(a.started_at), tb = Date.parse(b.started_at);
  if (ta !== tb) return ta < tb;
  return String(a.id) < String(b.id);
}

export function queueReason(blocker: JobRow): string {
  return `fila: ${JOB_LABEL[blocker.job_type] ?? blocker.job_type} em andamento`;
}

/** Running rows that make `self` yield (see `queueDecision`). */
export function queueBlockers(self: JobRow, rows: readonly JobRow[], now: number,
  opts: { exclusive?: readonly string[] } = {}): JobRow[] {
  const live = rows.filter((r) => r.id !== self.id && (r.status == null || r.status === "running") &&
    Number.isFinite(Date.parse(r.started_at)) && now - Date.parse(r.started_at) <= HEAVY_LEASE_MS);
  const blockers: JobRow[] = [];
  const exclusive = opts.exclusive ?? [];
  if (exclusive.includes(self.job_type))
    for (const r of live) if (exclusive.includes(r.job_type) && startedBefore(r, self)) blockers.push(r);
  if (isHeavyJob(self.job_type))
    for (const r of live) {
      if (!isHeavyJob(r.job_type)) continue;
      const pr = prio(r.job_type), ps = prio(self.job_type);
      if (pr > ps || (pr === ps && startedBefore(r, self))) blockers.push(r);
    }
  return blockers;
}

/**
 * Should `self` (whose own "running" row is already inserted) run now?
 * `rows` = running rows read after the insert (self may be among them).
 */
export function queueDecision(self: JobRow, rows: readonly JobRow[], now: number,
  opts: { exclusive?: readonly string[] } = {}): QueueDecision {
  const blockers = queueBlockers(self, rows, now, opts);
  if (!blockers.length) return { run: true };
  // Report the most important (then oldest) blocker.
  const blocker = blockers.slice().sort((a, b) => prio(b.job_type) - prio(a.job_type) || (startedBefore(a, b) ? -1 : 1))[0]!;
  return { run: false, blocker, reason: queueReason(blocker) };
}

/**
 * Short higher-priority jobs worth waiting for (bug hunt 2026-11-09). Research
 * starts every 5 min at :x2/:x7 and lasts 2-8 s; the managed rotation calls the
 * rosters/archive slots at :07/:22/:37/:52, so they always arrived ~0.1-0.8 s
 * after it and yielded: no `scheduled_rosters` success from 15:07 to 19:00 UTC.
 */
export const SHORT_HEAVY_JOBS: readonly string[] = ["scheduled_research"];
/** Longest a yielding job waits (inside its own budget) for a short blocker to finish. */
export const QUEUE_WAIT_MAX_MS = 10_000;
export const QUEUE_WAIT_POLL_MS = 1_500;

/**
 * Pure: may `self` wait and recheck instead of yielding now? Only when it has to
 * yield and EVERY blocker is a short job (`SHORT_HEAVY_JOBS`) of strictly higher
 * priority: never behind settlement, a full sync, a same-priority job or the
 * feed group (those keep the old yield-and-retry-next-tick rule).
 */
export function queueWaitWorthy(self: JobRow, rows: readonly JobRow[], now: number,
  opts: { exclusive?: readonly string[] } = {}): boolean {
  const blockers = queueBlockers(self, rows, now, opts);
  return blockers.length > 0 && blockers.every((b) =>
    SHORT_HEAVY_JOBS.includes(b.job_type) && prio(b.job_type) > prio(self.job_type) &&
    !(opts.exclusive ?? []).includes(b.job_type));
}
/** Time left for the work itself after waiting (rosters: kickoff rosters + Liquipedia need ~12 s). */
export const QUEUE_WAIT_RESERVE_MS = 12_000;
/** Pure: how long a run with this deadline may wait in the queue (0 = no deadline: inline callers never wait). */
export function queueWaitBudgetMs(deadline: number | null, now: number): number {
  if (deadline === null || !Number.isFinite(deadline)) return 0;
  return Math.max(0, Math.min(QUEUE_WAIT_MAX_MS, deadline - now - QUEUE_WAIT_RESERVE_MS));
}
