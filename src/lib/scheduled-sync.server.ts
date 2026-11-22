/**
 * One scheduled PandaScore sync run (shared by the GitHub OIDC cron route and
 * the managed Lovable schedule). Callers MUST authenticate before calling.
 * Overlapping runs are skipped via the "running" log guard.
 */
import { errorText } from "@/lib/error-text";
export type ScheduledSyncMode="live"|"full"|"history_daily"|"history_2026"|"history_cs2"|"rosters";
/** Job types that share the PandaScore feed overlap guard. Settlement has
 * its own lease (scheduled-settlement.server.ts) and never blocks a sync. */
export const SYNC_JOB_TYPES=["scheduled_live","scheduled_full","scheduled_history","scheduled_history_2026","scheduled_history_cs2","scheduled_rosters"];
/** Managed "full" calls alternate with the CS2-era archive (see engine/sync-rotation). Fails safe to "full". */
export async function chooseManagedFullMode(now=Date.now()):Promise<"full"|"history_cs2"|"rosters">{
  try{
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db:any=supabaseAdmin;
    const [full,hist,ros]=await Promise.all([
      db.from("data_sync_logs").select("started_at").eq("source_id","pandascore").eq("job_type","scheduled_full")
        .eq("status","success").order("started_at",{ascending:false}).limit(1).maybeSingle(),
      // `skipped` rows (queue/overlap losers, no work done) say nothing about the archive or the rosters.
      db.from("data_sync_logs").select("started_at,status,details").eq("source_id","pandascore").eq("job_type","scheduled_history_cs2")
        .neq("status","skipped").order("started_at",{ascending:false}).limit(1).maybeSingle(),
      // Last rosters runs: when the Liquipedia step last really ran (hourly priority, sync-rotation).
      db.from("data_sync_logs").select("started_at,details").eq("source_id","pandascore").eq("job_type","scheduled_rosters")
        .neq("status","skipped").order("started_at",{ascending:false}).limit(6),
    ]);
    if(full.error||hist.error||ros.error)return "full";
    const {managedFullRotation,lastRostersMapsAt}=await import("@/lib/engine/sync-rotation");
    const rosRows=(ros.data??[]) as {started_at:string;details:unknown}[];
    const d=hist.data?.details;
    const exhausted=hist.data?.status==="success"&&d&&typeof d==="object"&&(d as any).historyExhausted===true;
    return managedFullRotation({now,lastFullOkAt:full.data?.started_at??null,
      lastHistoryAt:hist.data?.started_at??null,historyExhausted:!!exhausted,
      lastRostersAt:rosRows[0]?.started_at??null,lastRostersMapsAt:rosRows.length?lastRostersMapsAt(rosRows):null});
  }catch{return "full";}
}

/** Minimum time left in the budget to start the final reconciler (pick recording). */
export const RECORD_MIN_LEFT_MS=6_000;
/** Live mode (2026-11-16): the display-only Liquipedia map step used to run until 2 s before the deadline,
 * so every time it hit its timeout the reconciler (final settlement + pick recording) was pushed to the next
 * run (27 partial live runs in 24 h). It now stops early enough to leave the reconciler its time, and only
 * starts with at least 6 s of its own; otherwise the "rosters" rotation collects the maps. */
export const LIVE_ENRICHMENT_RESERVE_MS=RECORD_MIN_LEFT_MS+4_000;
export function liveEnrichmentDeadline(deadline:number|null,now:number):number|null{
  if(deadline===null)return null;
  const end=deadline-LIVE_ENRICHMENT_RESERVE_MS;
  return end-now>=6_000?end:null;
}

/** Which sync modes run the model refresh (`updatePredictionHistory`). The live mode no longer does
 * (2026-11-16): it used to run it whenever a match had just finished, and the refresh (9-17 s: the whole
 * finished history, the learned model, the Elo challenger) pushed the final reconciler (pick recording)
 * out of the 22 s budget in 34 of the 72 such live runs in 48 h. The full sync runs it in every run
 * (~every 30 min), and the pick's Elo keeps a 24 h embargo (R42), so a match that just finished cannot
 * change a forecast recorded before then; the live run keeps its time for settlement and recording. */
export function wantsModelRefresh(mode:ScheduledSyncMode,fetched:number):boolean{
  return mode==="full"||mode==="history_daily"||((mode==="history_2026"||mode==="history_cs2")&&fetched>0);
}

/**
 * True when the 2026 / CS2-era archive already reached its boundary: the SAME
 * cursor rule `syncPandascoreSchedule` applies (last successful row,
 * `next2026ArchivePage` = null), which then fetches nothing. One indexed read.
 * Any doubt (read error, no row, legacy recheck page) = false: the normal run decides.
 */
export async function archiveExhausted(db:any,mode:"history_2026"|"history_cs2"):Promise<boolean>{
  try{
    const {data,error}=await db.from("data_sync_logs").select("details")
      .eq("source_id","pandascore").eq("job_type",mode==="history_cs2"?"scheduled_history_cs2":"scheduled_history_2026")
      .eq("status","success").order("started_at",{ascending:false}).limit(1);
    if(error)return false;
    const last=Array.isArray(data)?data[0]??null:null;
    if(!last)return false;
    const {next2026ArchivePage}=await import("@/lib/providers/history-2026");
    const {nextCs2ArchivePage}=await import("@/lib/providers/history-cs2");
    return (mode==="history_cs2"?nextCs2ArchivePage(last):next2026ArchivePage(last))===null;
  }catch{return false;}
}

export async function runScheduledSync(mode:ScheduledSyncMode,opts:{budgetMs?:number}={}):Promise<Response>{
  const runStart=Date.now();
  const deadline=opts.budgetMs?runStart+opts.budgetMs:null;
  const outOfTime=()=>deadline!==null&&Date.now()>deadline;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // A finished archive fetches nothing, but the run around it still did the early
  // settlement, the bot ledger refresh and pick recording (~14 s each, 4-8 times
  // an hour from GitHub; DB incident 2026-11-09). Those run in the live/full syncs
  // and the settlement job anyway. No log row: the cursor and rotation stay as they are.
  if((mode==="history_2026"||mode==="history_cs2")&&await archiveExhausted(supabaseAdmin,mode))
    return Response.json({status:"skipped",reason:"archive_exhausted",mode},{status:202});
  // Close orphaned "running" logs first (auditable timeout, row kept).
  try {
    const { reapStaleSyncJobs } = await import("@/lib/settlement/settlement.server");
    await reapStaleSyncJobs(supabaseAdmin);
  } catch { /* Reaping is best effort; the sync itself must still run. */ }
  // Worker-bound runs cannot outlive ~30s; rows older than the worker stale
  // limit were just reaped above, so they no longer block this run.
  const {WORKER_JOB_STALE_MS}=await import("@/lib/engine/settlement");
  const runningAfter = new Date(Date.now() - WORKER_JOB_STALE_MS).toISOString();
  const { data: active, error: queryError } = await supabaseAdmin
    .from("data_sync_logs")
    .select("id")
    .eq("source_id", "pandascore")
    .eq("status", "running")
    .in("job_type", SYNC_JOB_TYPES)
    .gte("started_at", runningAfter)
    .limit(1);
  if (queryError) return Response.json({ error: "Falha ao verificar execução." }, { status: 500 });
  if (active?.length) return Response.json({ status: "skipped", reason: "already_running" }, { status: 202 });

  const jobType = mode === "live" ? "scheduled_live" :
    mode === "history_2026" ? "scheduled_history_2026" :
    mode === "history_cs2" ? "scheduled_history_cs2" :
    mode === "rosters" ? "scheduled_rosters" :
    mode === "history_daily" ? "scheduled_history" : "scheduled_full";
  // Bounded exponential backoff after repeated failures (e.g. worker
  // timeouts): skipped calls write no log row, so failures never spam.
  const { data: recentRuns } = await supabaseAdmin.from("data_sync_logs")
    .select("job_type,status,started_at,finished_at,error_message")
    .eq("source_id", "pandascore").eq("job_type", jobType)
    .order("started_at", { ascending: false }).limit(8);
  const { cronBackoff } = await import("@/lib/engine/integration-health");
  const backoff = cronBackoff((recentRuns ?? []) as any[], Date.now());
  if (!backoff.allowed) {
    return Response.json({ status: "skipped", reason: "backoff",
      consecutiveFailures: backoff.consecutiveFailures, nextAttemptAt: backoff.nextAttemptAt }, { status: 202 });
  }

  const startedAt = new Date().toISOString();
  const { data: job, error: startError } = await supabaseAdmin.from("data_sync_logs")
    .insert({
      source_id: "pandascore",
      job_type: jobType,
      started_at: startedAt,
      status: "running",
    })
    .select("id")
    .single();
  if (startError || !job) {
    return Response.json({ error: "Falha ao registrar sincronização." }, { status: 500 });
  }
  // Insert-then-recheck (DB incident 2026-11-09): the check above and the insert
  // are not atomic, so GitHub + managed calls arriving together both ran. The
  // oldest feed job wins; a heavy mode (full/archives/rosters) also yields to a
  // running settlement (or, for archives/rosters, research/ML). Live is not heavy.
  // Behind a short higher-priority job only (research, 2-8 s at :x2/:x7, the same
  // minutes as the managed rotation slots), a budgeted run waits and rechecks for
  // up to QUEUE_WAIT_MAX_MS, keeping >= 12 s for its own work; otherwise it yields
  // as before (bug hunt 2026-11-09: rosters lost every slot from 15:07 UTC on).
  {
    const { heavyQueueCheck, markSkipped } = await import("@/lib/job-queue.server");
    const { queueWaitBudgetMs } = await import("@/lib/engine/job-queue");
    const queue = await heavyQueueCheck(supabaseAdmin, { id: job.id, job_type: jobType, started_at: startedAt },
      { exclusive: SYNC_JOB_TYPES, maxWaitMs: queueWaitBudgetMs(deadline, Date.now()) });
    if (!queue.run) {
      await markSkipped(supabaseAdmin, job.id, queue.reason).catch(() => undefined);
      const sameFeed = queue.blocker && SYNC_JOB_TYPES.includes(queue.blocker.job_type);
      return Response.json({ status: "skipped", reason: sameFeed ? "already_running" : "queued", detail: queue.reason }, { status: 202 });
    }
  }

  // Phase breadcrumb: if the worker is killed, the interrupted row shows
  // where it stopped (diagnosis, never a success claim).
  const mark=async(phase:string)=>{
    try{await supabaseAdmin.from("data_sync_logs").update({details:{mode,phase,elapsedMs:Date.now()-runStart}})
      .eq("id",job.id).eq("status","running");}catch{/* diagnostic only */}
  };
  const deferred:string[]=[];
  await mark("liquidação inicial");
  // Settle first: if the worker is cancelled later in this run, results saved
  // by earlier runs are still reconciled. Idempotent (pending rows only).
  let earlySettlement: import("@/lib/settlement/settlement.server").SettlementRun | null = null;
  let earlySettlementIssue: string | null = null;
  try {
    const { settlePendingLedgers } = await import("@/lib/settlement/settlement.server");
    earlySettlement = await settlePendingLedgers(supabaseAdmin);
  } catch (error) {
    earlySettlement = null;
    earlySettlementIssue = error instanceof Error ? error.message.slice(0, 180) : "Falha na liquidação inicial.";
  }
  try {
    await mark(mode==="live"?"atualização ao vivo":"agenda PandaScore");
    const result = mode === "live"
      ? await (async () => {
          const { refreshPandascoreLiveMatches } = await import("@/lib/providers/pandascore-live.server");
          const live = await refreshPandascoreLiveMatches();
          // Finished maps of ongoing tournaments reach the 90-day stats quickly
          // (re-read every ~45 min, at most 2 Liquipedia requests per live run).
          let liquipediaMaps: unknown = null;
          const mapsDeadline = liveEnrichmentDeadline(deadline, Date.now());
          if (mapsDeadline !== null) {
            try {
              const { collectLiquipediaMaps } = await import("@/lib/liquipedia-maps.server");
              liquipediaMaps = await collectLiquipediaMaps(supabaseAdmin, { deadline: mapsDeadline, maxRequests: 2, ongoingOnly: true });
            } catch (e) { liquipediaMaps = { error: errorText(e, 120) }; }
          }
          return {fetched:live.checked,imported:live.updated,...live,liquipediaMaps};
        })()
      : mode === "rosters"
      ? await (async () => {
          // Roster snapshots for the teams that play in the next 48h (evidence channel).
          const { refreshKickoffRosters } = await import("@/lib/engine/kickoff-rosters.server");
          // Up to 40 teams via the PandaScore list endpoint (1 request per 50 teams);
          // it stops 12 s before the deadline so the Liquipedia step keeps its ~8-10 s.
          const r = await refreshKickoffRosters(supabaseAdmin, { deadline: deadline ? deadline - 12_000 : undefined });
          // Then Liquipedia map results (official API, shared 2s gate), a few requests per run:
          // 4 since 2026-11-09 (was 3): <= 1 category read + <= 2 event searches + >= 1 content batch.
          // Runs before the Valve archive since 2026-11-09 (it got only the leftover seconds).
          let liquipediaMaps: unknown = null;
          if (deadline && !outOfTime()) {
            try {
              const { collectLiquipediaMaps } = await import("@/lib/liquipedia-maps.server");
              liquipediaMaps = await collectLiquipediaMaps(supabaseAdmin, { deadline: deadline - 3_000, maxRequests: 4 });
            } catch (e) { liquipediaMaps = { error: errorText(e, 120) }; }
          }
          // Then the official monthly Valve VRS archive (as-of rank + roster evidence for past games).
          let valveArchive: unknown = null;
          if (!outOfTime()) {
            try {
              const { importValveArchive } = await import("@/lib/valve-archive.server");
              valveArchive = await importValveArchive(supabaseAdmin, { maxEditions: 4, deadline: deadline ? deadline - 1_000 : undefined });
            } catch (e) { valveArchive = { error: errorText(e, 120) }; }
          }
          // One team identity across sources (DB-only, cheap).
          let teamAliases: unknown = null;
          if (!outOfTime()) {
            try {
              const { resolveTeamAliases } = await import("@/lib/team-identity.server");
              teamAliases = await resolveTeamAliases(supabaseAdmin);
            } catch (e) { teamAliases = { error: errorText(e, 120) }; }
          }
          // Polymarket labels that differ from our names (co_match, >= 2 series; Gamma read-only).
          let polymarketAliases: unknown = null;
          if (!outOfTime() && (!deadline || deadline - Date.now() > 10_000)) {
            try {
              const { resolvePolymarketAliases } = await import("@/lib/polymarket-aliases.server");
              polymarketAliases = await resolvePolymarketAliases(supabaseAdmin);
            } catch (e) { polymarketAliases = { error: errorText(e, 120) }; }
          }
          return { fetched: r.attempted, imported: r.snapshots, ...r, valveArchive, liquipediaMaps, teamAliases, polymarketAliases };
        })()
      : await (async () => {
          const {syncPandascoreSchedule}=await import("@/lib/providers/pandascore.server");
          return syncPandascoreSchedule(mode === "history_2026" ? "history_2026" :
            mode === "history_cs2" ? "history_cs2" :
            mode === "history_daily" ? "history_daily" : "full");
        })();
    // Non-critical enrichment runs after the main provider sync.
    // Never fail the schedule because premium fields or historical training
    // data are still missing; report explicit reasons instead.
    let modelStatus: import("@/lib/engine/prediction-jobs.server").PredictionJobResult | null = null;
    let modelIssue: string | null = null;
    let titleStatus: unknown = null;
    const wantsModel = wantsModelRefresh(mode, result.fetched);
    if (wantsModel && outOfTime()) deferred.push("modelo");
    else if (wantsModel) {
      await mark("modelo");
      try {
        const {updatePredictionHistory}=await import("@/lib/engine/prediction-jobs.server");
        modelStatus=await updatePredictionHistory();
      } catch(error) {
        modelIssue=error instanceof Error?error.message.slice(0,180):"Falha na atualização das previsões.";
      }
      try {
        const {backfillPandascoreTournamentTitles}=await import("@/lib/providers/pandascore-titles.server");
        titleStatus=await backfillPandascoreTournamentTitles(15);
      } catch { /* Stage names remain pending; never fabricate a title. */ }
    }
    // A live refresh must also settle/publish official bot ledger
    // entries, even when there are no newly finished PandaScore matches.
    // Otherwise the Bot WinRate history can lag until the next full sync.
    // Do not run twice when the model pipeline already refreshed it.
    let independentLedger:import("@/lib/bot-winrate.server").BotRefreshStatus|null=null;
    let independentLedgerIssue:string|null=null;
    // New bot picks and Polymarket-only signals are created by the full
    // sync (every 15 min); the live run stays short (feed + settlement).
    const light=mode==="live"||mode==="rosters";
    if(!light&&!modelStatus?.botLedgerReady&&outOfTime())deferred.push("histórico do bot");
    else if(!light&&!modelStatus?.botLedgerReady){
      await mark("histórico do bot");
      try{
        const {refreshBotWinrate}=await import("@/lib/bot-winrate.server");
        independentLedger=await refreshBotWinrate(supabaseAdmin);
      }catch(error){
        independentLedgerIssue=error instanceof Error?error.message.slice(0,180):
          "Falha na sincronização do histórico Bot WinRate.";
      }
    }
    // Independently capture Gamma-only opinions before kickoff (full sync). This ledger cannot alter the official
    // bookmaker/ROI pick history and never reconstructs old picks.
    let catalogSignals:import("@/lib/bot-catalog-ledger.server").CatalogLedgerSync|null=null;
    let catalogIssue:string|null=null;
    if(mode==="full"&&outOfTime())deferred.push("sinais Polymarket");
    else if(mode==="full"){
      await mark("sinais Polymarket");
      try{
        const {refreshCatalogBotSignals}=await import("@/lib/bot-catalog-ledger.server");
        catalogSignals=await refreshCatalogBotSignals(supabaseAdmin);
      }catch(error){
        catalogIssue=error instanceof Error?error.message.slice(0,180):
          "Falha ao atualizar o histórico dos sinais dos bots.";
      }
    }
    // Dedicated idempotent reconciler on EVERY mode: resolves forecasts and
    // settles picks/signals as soon as a final official result is saved.
    let settlement: import("@/lib/settlement/settlement.server").SettlementRun | null = null;
    let settlementIssue:string|null=null;
    // Recording picks needs a few seconds: start it only with >= 6 s left (the next run, a minute
    // later, records what this one deferred; every record is still made before kickoff).
    const {RECONCILER_STAGE,deferralIssues}=await import("@/lib/sync-deferral");
    if (outOfTime() || (deadline!==null && deadline-Date.now()<RECORD_MIN_LEFT_MS)) deferred.push(RECONCILER_STAGE);
    else try {
      await mark(RECONCILER_STAGE);
      const { settleOfficialRecords } = await import("@/lib/settlement/settlement.server");
      settlement = await settleOfficialRecords(supabaseAdmin,{skipSettle:earlySettlement!==null});
    } catch(error) {
      settlementIssue=error instanceof Error?error.message.slice(0,180):
        "Falha na liquidação dos registros oficiais.";
    }
    if (earlySettlement) {
      const { mergeSettlementRuns } = await import("@/lib/settlement/settlement.server");
      settlement = mergeSettlementRuns(earlySettlement, settlement);
    }
    // Optional model eligibility and missing premium evidence are normal
    // diagnostics. Failed required operations must not report success.
    // A successful independent ledger retry supersedes its earlier issue.
    const botLedgerIssue=independentLedger?.enabled?null:
      independentLedgerIssue??independentLedger?.reason??modelStatus?.botLedgerIssue??null;
    // Enrichment steps (Liquipedia maps, Valve archive, team aliases, Polymarket aliases)
    // were run but their results were dropped from the log; keep a compact copy and turn
    // their failures into issues (2026-11-09).
    const {enrichmentLog}=await import("@/lib/sync-enrichment-log");
    const enrichment=enrichmentLog(result as Record<string,unknown>);
    const {subtaskIssues,liquipediaSourcePatch}=await import("@/lib/engine/sync-observability");
    const sub=(k:string)=>(k in result?(result as Record<string,unknown>)[k]??null:null) as import("@/integrations/supabase/types").Json;
    const issues=[
      ...enrichment.issues,
      ...subtaskIssues([{label:"aliases Polymarket",value:sub("polymarketAliases")}]),
      ...(modelIssue?["Falha no modelo: "+modelIssue]:[]),
      ...(botLedgerIssue?["Falha no histórico do bot: "+botLedgerIssue]:[]),
      ...(catalogIssue?["Falha na pesquisa de mercados: "+catalogIssue]:[]),
      ...(earlySettlementIssue?["Falha na liquidação inicial: "+earlySettlementIssue]:[]),
      ...(settlementIssue?["Falha na liquidação: "+settlementIssue]:[]),
      ...(settlement?.issues??[]).map(issue=>"Liquidação parcial: "+issue),
      // A heavy mode handing the final reconciler to the live job (every 3 min) is an expected
      // hand-off, kept in the details, not a failure (sync-deferral.ts, 2026-11-14).
      ...deferralIssues(mode,deferred).issues,
    ];
    const status=issues.length?"partial":"success";
    const finishedAt = new Date().toISOString();
    const [log, source] = await Promise.all([
      supabaseAdmin.from("data_sync_logs").update({
        status,
        finished_at: finishedAt,
        items_fetched: result.fetched,
        items_upserted: result.imported,
        // Sync success and model readiness are separate outcomes.
        // Keep the model warning visible to administrators.
        error_message: issues.length?issues.join(" | ").slice(0,1000):null,
        details: {
          mode,
          historyPage: "historyPage" in result ? result.historyPage : null,
          historyYear: mode === "history_2026" ? 2026 : null,
          historyPagesFetched: "historyPagesFetched" in result ? result.historyPagesFetched : null,
          historySourceRows: "historySourceRows" in result ? result.historySourceRows : null,
          historyUndated: "historyUndated" in result ? result.historyUndated : null,
          historyOldestSeen: "historyOldestSeen" in result ? result.historyOldestSeen : null,
          historyExhausted: "historyExhausted" in result ? result.historyExhausted : null,
          historyBoundaryConfirmed: "historyBoundaryConfirmed" in result ? result.historyBoundaryConfirmed : null,
          historyOldYearStreak: "historyOldYearStreak" in result ? result.historyOldYearStreak : null,
          historyEligible: "historyEligible" in result ? result.historyEligible : null,
          historyMissingDate: "historyMissingDate" in result ? result.historyMissingDate : null,
          historyMissingScore: "historyMissingScore" in result ? result.historyMissingScore : null,
          historyMissingTeams: "historyMissingTeams" in result ? result.historyMissingTeams : null,
          newlyFinished: "newlyFinished" in result ? result.newlyFinished : null,
          modelHistoricFixtures: modelStatus?.historicFixtures ?? null,
          modelEvaluated: modelStatus?.evaluated ?? null,
          modelPredictionsInserted: modelStatus?.predictionsInserted ?? null,
          modelPredictionsResolved: modelStatus?.predictionsResolved ?? null,
          modelSkippedReason: modelStatus?.skippedReason ?? null,
          learnedModelEvaluated: modelStatus?.learnedModelEvaluated ?? null,
          learnedModelEligible: modelStatus?.learnedModelEligible ?? null,
          learnedTrainSize: modelStatus?.learnedTrainSize ?? null,
          learnedHoldoutSize: modelStatus?.learnedHoldoutSize ?? null,
          learnedHoldoutBrier: modelStatus?.learnedHoldoutBrier ?? null,
          learnedBaselineBrier: modelStatus?.learnedBaselineBrier ?? null,
          learnedHoldoutAccuracy: modelStatus?.learnedHoldoutAccuracy ?? null,
          learnedBaselineAccuracy: modelStatus?.learnedBaselineAccuracy ?? null,
          eloChallenger: modelStatus?.eloChallenger ?? null,
          botLedgerReady: independentLedger?.enabled ?? modelStatus?.botLedgerReady ?? null,
          botPicksAdded: (modelStatus?.botPicksAdded ?? 0)+(independentLedger?.added ?? 0),
          botPicksSettled: (modelStatus?.botPicksSettled ?? 0)+(independentLedger?.settled ?? 0),
          botLedgerIssue,
          catalogSignalsAdded:catalogSignals?.added??null,
          catalogSignalsSettled:catalogSignals?.settled??null,
          catalogSignalsAbstained:catalogSignals?.abstained??null,
          catalogSignalsEligible:catalogSignals?.eligible??null,
          catalogSignalsIssue:catalogIssue,
          settlement,
          settlementIssue,
          issues,
          deferred,
          handedOffToLive: deferralIssues(mode,deferred).handedOffToLive,
          durationMs: Date.now()-runStart,
          modelIssue,
          titleStatusJson: titleStatus ? JSON.stringify(titleStatus) : null,
          liquipediaMaps: enrichment.liquipediaMaps as import("@/integrations/supabase/types").Json,
          valveArchive: enrichment.valveArchive as import("@/integrations/supabase/types").Json,
          teamAliases: enrichment.teamAliases as import("@/integrations/supabase/types").Json,
          polymarketAliases: sub("polymarketAliases"),
        },
      }).eq("id", job.id),
      supabaseAdmin.from("data_sources").update({
        status: "connected",
        enabled: true,
        last_sync_at: finishedAt,
        last_error: null,
      }).eq("id", "pandascore"),
    ]);
    const {applySourcePatch}=await import("@/lib/data-source-status.server");
    await applySourcePatch(supabaseAdmin,"liquipedia",liquipediaSourcePatch(sub("liquipediaMaps"),finishedAt));
    if (log.error || source.error) throw new Error("Falha ao registrar conclusão.");
    return Response.json({
      ...result,status,mode,modelStatus,modelIssue,
      botLedger:independentLedger,
      botLedgerIssue,
      catalogSignals,catalogIssue,titleStatus,settlement,settlementIssue,issues,
    });
  } catch (error) {
    // Never expose secrets or upstream payloads in HTTP errors.
    const message = error instanceof Error ? error.message.slice(0, 300) : "Erro desconhecido";
    await Promise.all([
      supabaseAdmin.from("data_sync_logs").update({
        status: "error",
        finished_at: new Date().toISOString(),
        error_message: message,
      }).eq("id", job.id),
      supabaseAdmin.from("data_sources").update({
        last_error: message,
      }).eq("id", "pandascore"),
    ]);
    return Response.json({ status: "error", message: "Falha na sincronização; consulte os logs do administrador." }, { status: 500 });
  }
}
