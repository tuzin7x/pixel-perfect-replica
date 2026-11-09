/**
 * Scheduled finite agents (`/api/cron/model-agents`), incremental since the
 * DB incident of 2026-11-09: the single request that ran the five agents in
 * sequence hit the 20-min reaper (14:15 UTC). Now:
 *  - lease: one run at a time, worker-bound (3-min reaper), and the global
 *    heavy-job queue (yields to settlement / sync / research / ML);
 *  - time budget: a call starts agents only while `AGENT_BUDGET_MS` is left,
 *    always at least one, and resumes at the next agent on the following call
 *    (cursor in `details.nextStage`); the workflow calls until the cycle ends;
 *  - no agent is lost: every stage runs once per cycle in a fixed order; a
 *    stage whose worker died (row reaped / error) is skipped ONCE so it cannot
 *    starve the others, and is retried in the next cycle;
 *  - the latest row keeps the last known result of EVERY stage (`faceitAuth`,
 *    `roster`, `discovery`, `faceit`, model fields), so the admin panels that
 *    read only the newest row keep working.
 * The agents themselves (functions, limits, rules) are unchanged.
 */
export const AGENT_STAGES = ["faceit_auth", "roster", "discovery", "faceit", "model"] as const;
export type AgentStage = (typeof AGENT_STAGES)[number];
export const AGENT_BUDGET_MS = 20_000;
export const AGENT_JOB_TYPE = "model_agents";

type Db = any;
type LastRow = { status: string; details: unknown } | null;

/** Pure: index of the stage to start with, from the newest non-skipped row. */
export function nextAgentStage(last: LastRow): number {
  const d = last?.details && typeof last.details === "object" ? last.details as Record<string, unknown> : null;
  if (!last || !d) return 0;
  const n = AGENT_STAGES.length;
  if (last.status === "success" || last.status === "partial") {
    const i = Number(d["nextStage"]);
    return Number.isInteger(i) && i >= 0 && i < n ? i : 0;
  }
  // error / reaped: the stage that was running when the worker died is skipped once.
  const cur = AGENT_STAGES.indexOf(String(d["currentStage"] ?? "") as AgentStage);
  return cur >= 0 ? (cur + 1) % n : 0;
}

/** Fields of the previous rows that the admin panels read, carried forward. */
const CARRY = ["faceitAuth", "roster", "discovery", "faceit", "model", "collector", "trainer", "training", "release",
  "oddsMakerBo3Eligible", "oddsMakerBo3TestCount", "oddsMakerBo3Brier", "oddsMakerBo3WilsonLower", "oddsMakerBo3Reason",
  "enrichedModelEligible", "enrichedModelReason", "enrichedTrainSize", "enrichedHoldoutSize", "enrichedFaceitSamples",
  "enrichedAwpySamples", "enrichedBrier", "enrichedEloBrier", "botPicksAdded", "botPicksSettled", "botLedgerReady",
  "botLedgerIssue", "predictionsInserted", "predictionsResolved", "stageResults"];

export async function runModelAgents(db: Db, opts: { budgetMs?: number; now?: () => number } = {}): Promise<{ httpStatus: number; body: Record<string, unknown> }> {
  const clock = opts.now ?? Date.now;
  const started = clock();
  const budget = opts.budgetMs ?? AGENT_BUDGET_MS;
  const { WORKER_JOB_STALE_MS } = await import("@/lib/engine/settlement");
  const { data: running, error: checkError } = await db.from("data_sync_logs")
    .select("id").eq("source_id", "faceit").eq("job_type", AGENT_JOB_TYPE)
    .eq("status", "running").gte("started_at", new Date(started - WORKER_JOB_STALE_MS).toISOString()).limit(1);
  if (checkError) return { httpStatus: 500, body: { error: "Falha no controle da execução." } };
  if (running?.length) return { httpStatus: 202, body: { status: "skipped", reason: "already_running" } };
  const { data: lastRows } = await db.from("data_sync_logs").select("status,details")
    .eq("source_id", "faceit").eq("job_type", AGENT_JOB_TYPE).neq("status", "skipped").neq("status", "running")
    .order("started_at", { ascending: false }).limit(1);
  const last = (lastRows ?? [])[0] ?? null;
  const prev = last?.details && typeof last.details === "object" ? last.details as Record<string, unknown> : {};
  let stage = nextAgentStage(last);
  const startedAt = new Date(started).toISOString();
  const carried: Record<string, unknown> = {};
  for (const k of CARRY) if (k in prev) carried[k] = prev[k];
  const { data: job, error: startError } = await db.from("data_sync_logs").insert({
    source_id: "faceit", job_type: AGENT_JOB_TYPE, status: "running", started_at: startedAt,
    details: { ...carried, currentStage: AGENT_STAGES[stage] },
  }).select("id").single();
  if (startError || !job) return { httpStatus: 500, body: { error: "Falha no registro do ciclo." } };
  const { heavyQueueCheck, markSkipped } = await import("@/lib/job-queue.server");
  const queue = await heavyQueueCheck(db, { id: job.id, job_type: AGENT_JOB_TYPE, started_at: startedAt },
    { exclusive: [AGENT_JOB_TYPE] });
  if (!queue.run) {
    await markSkipped(db, job.id, queue.reason).catch(() => undefined);
    return { httpStatus: 202, body: { status: "skipped", reason: "queued", detail: queue.reason } };
  }
  const details: Record<string, unknown> = { ...carried };
  const stageResults: Record<string, unknown> = { ...((carried["stageResults"] as Record<string, unknown>) ?? {}) };
  const ran: string[] = [];
  const issues: string[] = [];
  let fetched = 0, upserted = 0;
  try {
    while (ran.length < AGENT_STAGES.length) {
      if (ran.length && clock() - started > budget) break;
      const name = AGENT_STAGES[stage]!;
      // Breadcrumb: a worker killed inside this stage leaves its name for the cursor.
      await db.from("data_sync_logs").update({ details: { ...details, currentStage: name } }).eq("id", job.id).eq("status", "running");
      const ok = await runStage(db, name, details, (f, u) => { fetched += f; upserted += u; }, issues);
      stageResults[name] = { ok, at: new Date(clock()).toISOString() };
      ran.push(name);
      stage = (stage + 1) % AGENT_STAGES.length;
      if (stage === 0) break; // cycle complete: next call starts a new cycle
    }
    const cycleComplete = stage === 0;
    const status = issues.length ? "partial" : "success";
    const { error: logError } = await db.from("data_sync_logs").update({
      status, finished_at: new Date(clock()).toISOString(), items_fetched: fetched, items_upserted: upserted,
      error_message: issues.length ? issues.join(" | ").slice(0, 1000) : null,
      details: { ...details, stageResults, stagesRun: ran, nextStage: stage, cycleComplete, currentStage: null, durationMs: clock() - started },
    }).eq("id", job.id);
    if (logError) throw new Error("Falha no registro da auditoria de agentes.");
    return { httpStatus: 200, body: { status, stagesRun: ran, nextStage: AGENT_STAGES[stage], cycleComplete,
      faceitAuth: { authenticated: (details["faceitAuth"] as any)?.authenticated ?? null } } };
  } catch (error) {
    await db.from("data_sync_logs").update({
      status: "error", finished_at: new Date(clock()).toISOString(),
      error_message: error instanceof Error ? error.message.slice(0, 200) : "Erro desconhecido",
      details: { ...details, stageResults, stagesRun: ran, currentStage: AGENT_STAGES[stage] },
    }).eq("id", job.id);
    return { httpStatus: 500, body: { status: "error", message: "Falha no pipeline; consulte logs." } };
  }
}

/** One agent, exactly as the old sequential route ran it. Returns false when its result is partial. */
async function runStage(db: Db, name: AgentStage, details: Record<string, unknown>,
  count: (fetched: number, upserted: number) => void, issues: string[]): Promise<boolean> {
  switch (name) {
    case "faceit_auth": {
      // Verify the FACEIT API key with an actual authenticated GET.
      const { probeFaceitConnection } = await import("@/lib/providers/faceit.server");
      const a = await probeFaceitConnection();
      details["faceitAuth"] = { authenticated: a.authenticated, game: a.game, checkedAt: a.checkedAt };
      return true;
    }
    case "roster": {
      // Source-linked PandaScore player identities (unconfirmed roster observations).
      const { seedPandascoreRosterIdentities } = await import("@/lib/engine/pandascore-rosters.server");
      const r = await seedPandascoreRosterIdentities(db);
      details["roster"] = r;
      if (r.failures) { issues.push(r.reason ?? "elencos: falhas parciais"); return false; }
      return true;
    }
    case "discovery": {
      // FACEIT profile candidates; name-only candidates are never verified identities.
      const { discoverFaceitPlayerCandidates } = await import("@/lib/engine/faceit-discovery.server");
      const d = await discoverFaceitPlayerCandidates(db);
      details["discovery"] = d;
      if (d.failures) { issues.push(d.reason ?? "descoberta FACEIT: falhas parciais"); return false; }
      return true;
    }
    case "faceit": {
      const { refreshFaceitEvidence } = await import("@/lib/engine/enrichment-jobs.server");
      const s = await refreshFaceitEvidence(db);
      details["faceit"] = s;
      count(s.scanned, s.stored);
      if (!s.ready) { issues.push(s.reason ?? "FACEIT indisponível"); return false; }
      return true;
    }
    case "model": {
      const { updatePredictionHistory } = await import("@/lib/engine/prediction-jobs.server");
      const model = await updatePredictionHistory();
      Object.assign(details, {
        collector: "FACEIT server data v4", trainer: "chronological_24h_embargo",
        training: "Elo + source snapshots", release: "strict challenger gate",
        oddsMakerBo3Eligible: model.oddsMakerBo3Eligible, oddsMakerBo3TestCount: model.oddsMakerBo3TestCount,
        oddsMakerBo3Brier: model.oddsMakerBo3Brier, oddsMakerBo3WilsonLower: model.oddsMakerBo3WilsonLower,
        oddsMakerBo3Reason: model.oddsMakerBo3Reason,
        enrichedModelEligible: model.enrichedModelEligible, enrichedModelReason: model.enrichedModelReason,
        enrichedTrainSize: model.enrichedTrainSize, enrichedHoldoutSize: model.enrichedHoldoutSize,
        enrichedFaceitSamples: model.enrichedFaceitSamples, enrichedAwpySamples: model.enrichedAwpySamples,
        enrichedBrier: model.enrichedBrier, enrichedEloBrier: model.enrichedEloBrier,
        botPicksAdded: model.botPicksAdded, botPicksSettled: model.botPicksSettled,
        botLedgerReady: model.botLedgerReady, botLedgerIssue: model.botLedgerIssue,
        predictionsInserted: model.predictionsInserted, predictionsResolved: model.predictionsResolved,
      });
      if (!model.botLedgerReady) { issues.push(model.botLedgerIssue ?? "histórico do bot indisponível"); return false; }
      return true;
    }
  }
}
