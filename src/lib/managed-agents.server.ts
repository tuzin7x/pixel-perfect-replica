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

/** Pure: the agent whose last real run (skipped rows excluded) is the most overdue
 * relative to its own interval; null when none is due. Never run = most overdue. */
export function nextManagedAgent(lastRunAt: Partial<Record<ManagedAgent, string | null>>, now: number): ManagedAgent | null {
  let best: ManagedAgent | null = null, bestRatio = 1;
  for (const a of MANAGED_AGENTS) {
    const last = lastRunAt[a.jobType] ? Date.parse(lastRunAt[a.jobType]!) : NaN;
    const ratio = Number.isFinite(last) ? (now - last) / a.everyMs : Infinity;
    if (ratio >= bestRatio && (best === null || ratio > bestRatio)) { best = a.jobType; bestRatio = ratio; }
  }
  return best;
}

export async function runManagedAgents(db: Db, now = Date.now()): Promise<{ agent: ManagedAgent | null; httpStatus: number | null }> {
  const last: Partial<Record<ManagedAgent, string | null>> = {};
  await Promise.all(MANAGED_AGENTS.map(async (a) => {
    const { data } = await db.from("data_sync_logs").select("started_at").eq("job_type", a.jobType)
      .neq("status", "skipped").order("started_at", { ascending: false }).limit(1);
    last[a.jobType] = (data?.[0]?.started_at as string | undefined) ?? null;
  }));
  const agent = nextManagedAgent(last, now);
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
