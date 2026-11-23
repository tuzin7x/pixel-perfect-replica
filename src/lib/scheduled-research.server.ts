/**
 * Research/evaluation job (owner-approved 2026-11-06), split from settlement so
 * a slow research step can never delay recording or settling picks. Runs every
 * 5 min via /api/public/jobs/research (managed cron) with its own lease and log
 * (`data_sync_logs.job_type = scheduled_research`). Steps: V6/V7/map shadow
 * challengers, kickoff market snapshot, Polymarket odds series, CitoAPI link /
 * Pro collector, and the ML backup dispatcher. None of them creates or changes a pick.
 */
import { errorText } from "./error-text";
import { SINGLE_MODEL } from "./engine/single-model";
import { shadowStepOutput } from "./shadow-step-output";

type Db = any;
export const RESEARCH_JOB_TYPE = "scheduled_research";
export const RESEARCH_LEASE_MS = 4 * 60_000;
export const RESEARCH_BUDGET_MS = 25_000;
/** GitHub skips many schedules, so this backup keeps predict running. Since 2026-11-10 predict
 * is every 2 h, not hourly: the repository is private (2 000 free Actions minutes a month,
 * spent in 8 days) and a predict run bills 2 minutes; at most 12 runs a day
 * (`actions-budget.test.ts`). Was 50 / 45 min. */
export const ML_STALE_MS = 130 * 60_000;
export const ML_DISPATCH_COOLDOWN_MS = 120 * 60_000;

/** Pure: should the app re-dispatch the ML predict workflow? */
export function shouldDispatchMl(lastPredictAt: string | null, lastDispatchAt: string | null, now: number, hasToken: boolean): boolean {
  if (!hasToken) return false;
  const stale = !lastPredictAt || now - Date.parse(lastPredictAt) > ML_STALE_MS;
  const cooled = !lastDispatchAt || now - Date.parse(lastDispatchAt) > ML_DISPATCH_COOLDOWN_MS;
  return stale && cooled;
}

/** A train is heavy (the owner's runner, free but shared): at most one backup train per 6 h, and none
 * within 6 h of a train run (the daily schedule included). */
export const ML_TRAIN_COOLDOWN_MS = 6 * 3600_000;

/**
 * Pure: which job the ML backup dispatches (2026-11-14). After a PIPELINE_REV bump the current revision
 * has no registered version and every predict records nothing until a train registers new ones (r4 on
 * 2026-11-13: ~6 h without ML forecasts, trained by hand); `train` (which also evaluates and predicts in
 * the same run) is dispatched then, once per cooldown. Otherwise the stale-predict rule as before.
 * `currentRevVersions` null = the registry read failed: never a train on a guess.
 */
export function mlBackupJob(s: { lastPredictAt: string | null; lastDispatchAt: string | null; lastTrainAt: string | null;
  currentRevVersions: number | null; now: number; hasToken: boolean }): "train" | "predict" | null {
  if (!s.hasToken) return null;
  const trainCooled = !s.lastTrainAt || s.now - Date.parse(s.lastTrainAt) > ML_TRAIN_COOLDOWN_MS;
  if (s.currentRevVersions === 0 && trainCooled) return "train";
  return shouldDispatchMl(s.lastPredictAt, s.lastDispatchAt, s.now, true) ? "predict" : null;
}

const latest = (...isos: (string | null | undefined)[]) =>
  isos.filter((x): x is string => typeof x === "string" && Number.isFinite(Date.parse(x)))
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null;

/** Backup for GitHub's unreliable schedule: dispatch cs2-ml.yml (predict, or train after a revision bump). */
export async function maybeDispatchMl(db: Db, now = Date.now()): Promise<string> {
  const token = process.env.GITHUB_ACTIONS_TOKEN;
  const { ML_PIPELINE_REV } = await import("./engine/ml-rev");
  const [{ data: lp }, { data: ld }, { data: lt }, { data: ltd }, revRead] = await Promise.all([
    db.from("ml_runs").select("started_at").eq("kind", "predict").eq("status", "success").order("started_at", { ascending: false }).limit(1),
    db.from("data_sync_logs").select("started_at").eq("job_type", "ml_dispatch").order("started_at", { ascending: false }).limit(1),
    db.from("ml_runs").select("started_at").eq("kind", "train").order("started_at", { ascending: false }).limit(1),
    db.from("data_sync_logs").select("started_at").eq("job_type", "ml_dispatch").eq("details->>job", "train").order("started_at", { ascending: false }).limit(1),
    db.from("ml_model_versions").select("version", { count: "exact", head: true }).eq("params->>rev", ML_PIPELINE_REV),
  ]);
  const lastPredict = lp?.[0]?.started_at ?? null, lastDispatch = ld?.[0]?.started_at ?? null;
  const job = mlBackupJob({ lastPredictAt: lastPredict, lastDispatchAt: lastDispatch,
    lastTrainAt: latest(lt?.[0]?.started_at, ltd?.[0]?.started_at),
    currentRevVersions: revRead?.error || typeof revRead?.count !== "number" ? null : revRead.count, now, hasToken: Boolean(token) });
  if (!job) return token ? "fresh" : "no_token";
  const r = await fetch("https://api.github.com/repos/tuzin7x/pixel-perfect-replica/actions/workflows/cs2-ml.yml/dispatches", {
    method: "POST", signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "7x-intelligence-ml-backup" },
    body: JSON.stringify({ ref: "main", inputs: { job } }),
  });
  const ok = r.status === 204;
  await db.from("data_sync_logs").insert({ source_id: "pandascore", job_type: "ml_dispatch", status: ok ? "success" : "error",
    started_at: new Date(now).toISOString(), finished_at: new Date().toISOString(),
    error_message: ok ? null : `GitHub respondeu ${r.status}`,
    details: job === "train" ? { lastPredict, job, rev: ML_PIPELINE_REV } : { lastPredict, job } });
  return ok ? (job === "train" ? "dispatched_train" : "dispatched") : `error_${r.status}`;
}

export async function runScheduledResearch(opts: { receivedAt?: number; budgetMs?: number } = {}): Promise<{ status: string; steps?: Record<string, string>; issues?: string[] }> {
  const receivedAt = opts.receivedAt ?? Date.now();
  const deadline = receivedAt + (opts.budgetMs ?? RESEARCH_BUDGET_MS);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db: Db = supabaseAdmin;
  const since = new Date(Date.now() - RESEARCH_LEASE_MS).toISOString();
  const { data: active } = await db.from("data_sync_logs").select("id").eq("job_type", RESEARCH_JOB_TYPE).eq("status", "running").gte("started_at", since).limit(1);
  if (active?.length) return { status: "skipped" };
  const { data: job, error } = await db.from("data_sync_logs").insert({ source_id: "pandascore", job_type: RESEARCH_JOB_TYPE, status: "running",
    started_at: new Date().toISOString(), details: { receivedAt: new Date(receivedAt).toISOString() } }).select("id").single();
  // The log row also acts as the lease. Without it, running research could
  // overlap with another invocation and create duplicate shadow observations.
  // Fail closed and surface the reason instead of silently bypassing the lease.
  if (error || !job) {
    console.error("scheduled_research lease acquisition failed", error?.message);
    return { status: "error", steps: { lease: "erro: falha ao registrar execução: " + stepErrorText(error) } };
  }
  // Close the check-then-insert race like settlement does: the oldest running row
  // (then the smallest id) owns the lease; a loser closes its own row and stops.
  const { data: owners, error: recheckError } = await db.from("data_sync_logs").select("id,started_at")
    .eq("job_type", RESEARCH_JOB_TYPE).eq("status", "running").gte("started_at", since);
  if (recheckError) {
    await db.from("data_sync_logs").update({ status: "error", finished_at: new Date().toISOString(), error_message: "Falha ao confirmar exclusividade da pesquisa." })
      .eq("id", job.id).eq("status", "running");
    return { status: "error", steps: { lease: "erro: falha ao confirmar exclusividade" } };
  }
  const owner = (owners ?? []).slice().sort((a: any, b: any) =>
    a.started_at === b.started_at ? String(a.id).localeCompare(String(b.id)) : Date.parse(a.started_at) - Date.parse(b.started_at))[0];
  if (owner && owner.id !== job.id) {
    await db.from("data_sync_logs").update({ status: "skipped", finished_at: new Date().toISOString(), error_message: "Outra pesquisa já estava em andamento; nada foi alterado." })
      .eq("id", job.id).eq("status", "running");
    return { status: "skipped" };
  }
  // Global heavy-job queue (DB incident 2026-11-09): research yields to a running
  // settlement or full sync; the next 5-min tick does the work (every step is
  // idempotent and windowed, e.g. the kickoff snapshot has a 30-min window).
  const { heavyQueueCheck, markSkipped } = await import("./job-queue.server");
  const mine = (owners ?? []).find((r: any) => r.id === job.id);
  const queue = await heavyQueueCheck(db, { id: job.id, job_type: RESEARCH_JOB_TYPE, started_at: mine?.started_at ?? new Date().toISOString() });
  if (!queue.run) {
    await markSkipped(db, job.id, queue.reason);
    return { status: "skipped", steps: { fila: queue.reason } };
  }
  const steps: Record<string, string> = {};
  const issues: string[] = [];
  const step = (name: string, fn: () => Promise<StepOutput>) => runResearchStep(steps, issues, name, fn, deadline);
  const sf = () => import("./shadow-forecasts.server");
  // One clock and one read of the finished history / Liquipedia window for all
  // shadow steps of this run (were up to 3 + 2 identical reads per run).
  const ctx = (await sf()).shadowRunContext(db);
  // p12 (owner, 2026-11-15; engine/single-model.ts): ONE bot, ONE model. The research shadows (V6, V7, maps,
  // Glicko/ensemble, maps v2, market correction) and the ML backup dispatch are switched off: no new forecasts,
  // recorded rows kept. The steps stay in the log as "desligado (p12)" so the change is visible.
  const off = async () => "desligado (p12)";
  await step("shadow_v6", SINGLE_MODEL ? off : async () => { const m = await sf(); return shadowStepOutput(await m.recordShadowV6Forecasts(db, ctx.now, ctx)); });
  await step("shadow_v7", SINGLE_MODEL ? off : async () => { const m = await sf(); return shadowStepOutput(await m.recordShadowV7Forecasts(db, ctx.now, ctx)); });
  await step("shadow_mapas", SINGLE_MODEL ? off : async () => { const m = await sf(); return shadowStepOutput(await m.recordShadowMapForecasts(db, ctx.now, ctx)); });
  await step("shadow_glicko_ensemble", SINGLE_MODEL ? off : async () => { const m = await sf(); return shadowStepOutput(await m.recordShadowSeriesLabForecasts(db, ctx.now, ctx)); });
  await step("shadow_mapas_v2", SINGLE_MODEL ? off : async () => { const m = await sf(); return shadowStepOutput(await m.recordShadowMapV2Forecasts(db, ctx.now, ctx)); });
  await step("mercado", async () => String((await (await import("./market-snapshots.server")).recordMarketSnapshots(db)).recorded));
  await step("odds_serie", async () => String((await (await import("./odds-ticks.server")).recordOddsTicks(db)).recorded));
  // Market reference shadow (market-correction-v1/beta0) from the fresh ticks (own clock: the ticks
  // were written after ctx.now): evaluation only, never a pick.
  await step("shadow_mercado", SINGLE_MODEL ? off : async () => { const m = await sf(); return shadowStepOutput(await m.recordShadowMarketCorrectionForecasts(db, Date.now())); });
  // Paper value bets right after the fresh ticks: entry before kickoff, then CLV and result.
  await step("apostas_papel", async () => {
    const v = await import("./value-ledger.server");
    return `${await v.recordPaperBets(db)}/${await v.closePaperBets(db)}/${await v.settlePaperBets(db)}`;
  });
  // Match-integrity monitor (7x NEXT, migration 0185): snapshot of each linked fixture as known now, the
  // pre-registered simulated entry and its settlement. Display/evaluation only, never a pick or an order.
  await step("integridade", async () => {
    const r = await (await import("./integrity-recorder.server")).recordIntegrity(db, Date.now(), deadline);
    for (const e of r.errors.slice(0, 3)) if (e !== "sem_tempo" && e !== "desligado") issues.push("integridade: " + e);
    return `${r.matches}p/${r.snapshots}s/${r.entries}e/${r.settled}l`;
  });
  // Signal Center (seção 13): first prospective signal per linked fixture, append-only (migration 0182).
  await step("sinais", async () => {
    const r = await (await import("./terminal-signals.server")).captureUpcomingInitialSignals(db, deadline);
    return `${r.checked}p/${r.recorded}g`;
  });
  // The fictitious US$ 50 bankrolls were retired by the owner on 2026-11-11 (no display, no new
  // rows): their step is gone from this job. `bank_bets` stays as a sealed, append-only archive
  // and `bankrolls.server.ts` / `engine/bankrolls.ts` only document the rules of those rows.
  // CitoAPI (cito-collector.server.ts): the link job reads the schedule at most once a day on the
  // free plan (stores only Cito series ids in external_ids); the Pro collector is idle unless
  // CITO_PRO_ENABLED. Both run inside this job's heavy-queue slot; neither touches a pick.
  await step("cito_vinculo", async () => (await import("./cito-collector.server")).runCitoLink(db));
  await step("cito_pro", async () => (await import("./cito-collector.server")).runCitoProCollector(db, Date.now(), deadline));
  // Free plan: the veto of a linked fixture, at most twice per fixture, inside the monthly quota.
  await step("cito_veto_gratis", async () => (await import("./cito-collector.server")).runCitoFreeVeto(db, Date.now(), deadline));
  await step("cito_mapas_gratis", async () => (await import("./cito-collector.server")).runCitoFreeStats(db, Date.now(), deadline));
  // OddsPapi free plan (250 requests a month): price history of finished fixtures for the
  // closing price of reference books. Evaluation only; idle without ODDSPAPI_API_KEY.
  await step("oddspapi", async () => (await import("./oddspapi-collector.server")).runOddspapiCollector(db, Date.now(), deadline));
  await step("ml_backup", SINGLE_MODEL ? off : () => maybeDispatchMl(db));
  await step("selo_diario", async () => (await import("./ledger-digest.server")).sealLedgerDays(db));
  // One-time Liquipedia map-history backfill (Aug 2024 on; owner-approved 2026-11-11, R09). Last
  // step on purpose: it only uses the time the others left, at most 4 requests through the shared gate.
  await step("liquipedia_historico", async () => (await import("./liquipedia-backfill.server")).runLiquipediaBackfill(db, Date.now(), deadline));
  const failed = issues.length > 0 || Object.values(steps).some((v) => v.startsWith("erro") || v === "sem_tempo");
  if (job) await db.from("data_sync_logs").update({ status: failed ? "partial" : "success", finished_at: new Date().toISOString(),
    ...(issues.length ? { error_message: issues.join("; ").slice(0, 500) } : {}), details: issues.length ? { steps, issues } : { steps } })
    .eq("id", job.id).eq("status", "running");
  return { status: failed ? "partial" : "success", steps, ...(issues.length ? { issues } : {}) };
}

/** A step returns its log text, optionally with problems that must reach the job log's `issues`. */
export type StepOutput = string | { text: string; issues?: readonly string[] };

/** Runs one research step: out of time -> "sem_tempo"; a throw -> "erro: <code message>" (never a
 * bare "falha": database errors are plain objects, see `stepErrorText`); issues become "name: ...". */
export async function runResearchStep(steps: Record<string, string>, issues: string[], name: string,
  fn: () => Promise<StepOutput>, deadline: number, now: () => number = Date.now): Promise<void> {
  if (now() > deadline - 2_000) { steps[name] = "sem_tempo"; return; }
  try {
    const out = await fn();
    if (typeof out === "string") { steps[name] = out; return; }
    steps[name] = out.text;
    for (const i of out.issues ?? []) issues.push(`${name}: ${i}`);
  } catch (e) {
    steps[name] = "erro: " + stepErrorText(e);
  }
}

/** Readable cause of a failed step: database errors are plain objects (code, message),
 * not `Error`s, and used to be logged as a bare "falha" (data review 2026-11-09). */
export function stepErrorText(e: unknown): string {
  return errorText(e, 160);
}
