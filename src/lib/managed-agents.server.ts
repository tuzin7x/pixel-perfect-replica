/**
 * Managed agents (2026-11-10). FACEIT identity checks, the roster backfill and the model
 * agents ran ONLY from GitHub Actions; when the repository's free minutes ran out
 * (2026-11-09) they all stopped. They are plain HTTP jobs, so the managed scheduler
 * (`/api/public/jobs/agents`, every 20 min) now runs ONE of them per call, the most
 * overdue one. Each keeps its own log row, lease and heavy-job queue check, so a GitHub
 * call and a managed call never overlap. No new data source, no pick, gate or model change.
 */
type Db = any;

export const MANAGED_AGENTS = [
  { jobType: "faceit_auto_verify_job", everyMs: 60 * 60_000 },
  { jobType: "roster_backfill_job", everyMs: 3 * 60 * 60_000 },
  { jobType: "model_agents", everyMs: 4 * 60 * 60_000 },
] as const;
export type ManagedAgent = (typeof MANAGED_AGENTS)[number]["jobType"];
/** Time the work may take after the 202 reply (Worker post-response window). */
export const MANAGED_AGENT_BUDGET_MS = 22_000;
/** Agents whose work is a multi-call cycle (cursor in `details.nextStage`): only these resume early
 * (re-audit F09). The others have no cursor: an error there waits its interval, so a missing FACEIT
 * credential is never retried every 20 minutes. */
export const CYCLED_AGENTS: ReadonlySet<ManagedAgent> = new Set<ManagedAgent>(["model_agents"]);
/** Early resumes in a row at most: one per stage of a cycle (`AGENT_STAGES.length`, pinned by
 * model-agents.test.ts). A cycle that keeps failing then waits its normal interval again instead of
 * running every call and starving the other agents. */
export const MAX_EARLY_RESUMES = 5;

type AgentRow = { started_at?: string; status?: string; cycle_complete?: unknown };
/** Pure: the newest row left its cycle incomplete (budget out, or the worker died in a stage). */
export const leftCycleIncomplete = (row: AgentRow | undefined): boolean => !!row && (row.status === "error" ||
  ((row.status === "success" || row.status === "partial") && row.cycle_complete === false));
/** Pure: resume early only while the incomplete streak (newest first) is shorter than MAX_EARLY_RESUMES. */
export function resumesEarly(rowsNewestFirst: readonly AgentRow[]): boolean {
  if (!leftCycleIncomplete(rowsNewestFirst[0])) return false;
  let streak = 0;
  for (const r of rowsNewestFirst) { if (!leftCycleIncomplete(r)) break; streak++; }
  return streak < MAX_EARLY_RESUMES;
}

/** Pure: the agent whose last real run (skipped rows excluded) is the most overdue
 * relative to its own interval; null when none is due. Never run = most overdue.
 * Re-audit F09 (2026-11-14): an agent whose last run left its cycle INCOMPLETE (the time budget ran
 * out mid-cycle, `details.cycleComplete === false`, or the worker died in a stage) is due again on the very next call, ahead of the
 * agents that are merely due: each slice of the 4-hour model agents used to wait a whole interval
 * more. Its own lease, heavy-job queue and budget still apply, and a cycle advances at least one
 * stage per call, so the resume is bounded (5 stages); a complete cycle waits its normal interval. */
export function nextManagedAgent(lastRunAt: Partial<Record<ManagedAgent, string | null>>, now: number,
  incomplete: Partial<Record<ManagedAgent, boolean>> = {}): ManagedAgent | null {
  let best: ManagedAgent | null = null, bestRatio = 1;
  for (const a of MANAGED_AGENTS) {
    const last = lastRunAt[a.jobType] ? Date.parse(lastRunAt[a.jobType]!) : NaN;
    const ratio = !Number.isFinite(last) ? Infinity : incomplete[a.jobType] ? Number.MAX_VALUE : (now - last) / a.everyMs;
    if (ratio >= bestRatio && (best === null || ratio > bestRatio)) { best = a.jobType; bestRatio = ratio; }
  }
  return best;
}

export async function runManagedAgents(db: Db, now = Date.now()): Promise<{ agent: ManagedAgent | null; httpStatus: number | null }> {
  const last: Partial<Record<ManagedAgent, string | null>> = {};
  const incomplete: Partial<Record<ManagedAgent, boolean>> = {};
  await Promise.all(MANAGED_AGENTS.map(async (a) => {
    // Only the cycle flag of the details (re-audit F09), not the whole carried-forward object.
    const cycled = CYCLED_AGENTS.has(a.jobType);
    const { data } = await db.from("data_sync_logs").select("started_at,status,cycle_complete:details->cycleComplete").eq("job_type", a.jobType)
      .neq("status", "skipped").order("started_at", { ascending: false }).limit(cycled ? MAX_EARLY_RESUMES : 1);
    const rows = (data ?? []) as AgentRow[];
    last[a.jobType] = rows[0]?.started_at ?? null;
    // Incomplete = the budget ran out mid-cycle, or the worker died inside a stage (status error, which
    // the cursor skips once). Production 11/11 15:53 and 13/11 03:31: a cycle died in its first stage and
    // the other four waited 4-5 h for the next slot. Bounded by MAX_EARLY_RESUMES in a row.
    incomplete[a.jobType] = cycled && resumesEarly(rows);
  }));
  const agent = nextManagedAgent(last, now, incomplete);
  if (!agent) return { agent: null, httpStatus: null };
  if (agent === "faceit_auto_verify_job") {
    const { runFaceitAutoVerify } = await import("@/lib/faceit-auto-verify.server");
    return { agent, httpStatus: (await runFaceitAutoVerify(db)).status };
  }
  if (agent === "roster_backfill_job") {
    const { runRosterBackfill } = await import("@/lib/roster-backfill.server");
    return { agent, httpStatus: (await runRosterBackfill(db, { budgetMs: MANAGED_AGENT_BUDGET_MS })).status };
  }
  const { runModelAgents } = await import("@/lib/model-agents.server");
  return { agent, httpStatus: (await runModelAgents(db)).httpStatus };
}
