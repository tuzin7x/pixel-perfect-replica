import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import { buildWalletMovementAlerts, WALLET_MOVEMENT_SCORE_VERSION } from "@/features/terminal/lib/wallet-alert-evidence";
import { findRecordedCrossPageSwitches, type RecordedSwitchTrade } from "@/features/terminal/lib/wallet-cross-page-switches";
import { WALLET_INCREMENTAL_LEASE_MS } from "./pro-terminal-contracts";
import { DEFAULT_LARGE_TRADE_USD } from "@/features/terminal/lib/terminal-large-movements";
import { anomalyEvidenceId, loadActiveCs2Markets, walletTradeKey } from "./wallet-sync.server";
import {
  fetchWalletIncrementalPage,
  validateWalletIncrementalCheckpoint,
  WalletIncrementalController,
  type WalletIncrementalCheckpointStore,
  type WalletIncrementalRow,
  type WalletIncrementalSink,
} from "./polymarket/wallet-incremental";

const scope = "cs2-wallet-incremental-v1";
const budgetMs = 18_000;
const checkpointConfig = {
  maxConcurrent: 1,
  // 7x NEXT (2026-11-23): 8 requests per 5-minute round, still far below the public Data API limits.
  maxRequestsPerRound: 8,
  maxRequestsPerMinute: 30,
  // Room to load an oversized checkpoint once so the controller can prune it (it stays far below after).
  maxCheckpointBytes: 4_000_000,
};
const iso = (time: number) => new Date(time).toISOString();
type CheckpointRow = {
  scope_id: string;
  revision: number;
  checkpoint: Json;
  lease_id: string | null;
  lease_until: string;
};
type Receipt = {
  fill_key: string;
  trade_id: string;
  wallet_id: string;
  received_at: string;
  created_at: string;
  inserted: boolean;
};
type CloudDb = SupabaseClient<
  Database & {
    public: {
      Tables: {
        wallet_incremental_checkpoints: {
          Row: CheckpointRow;
          Insert: Pick<CheckpointRow, "scope_id">;
          Update: Partial<CheckpointRow>;
          Relationships: [];
        };
      };
      Functions: {
        wallet_append_incremental_page: {
          Args: { p_scope: string; p_lease: string; p_rows: Json };
          Returns: Receipt[];
        };
      };
    };
  }
>;
type Trace = {
  hash: string;
  fillKey: string;
  tradeId: string;
  eventAt: string;
  observedAt: string;
  ingestedAt: string;
  processedAt: string | null;
  outcome: "alert_recorded" | "below_reference" | "no_confirmed_pattern" | "processing_pending";
  alertIds: string[];
  inserted: boolean;
  crossPageHistory: "checked" | "capped" | "unavailable" | "not_applicable";
  lane: "head" | "history" | "unknown";
};

async function acquire(db: CloudDb, leaseId: string, signal: AbortSignal) {
  const table = () => db.from("wallet_incremental_checkpoints");
  const bootstrap = await table()
    .upsert(
      { scope_id: scope },
      {
        onConflict: "scope_id",
        ignoreDuplicates: true,
      },
    )
    .abortSignal(signal);
  if (bootstrap.error) throw new Error("checkpoint_storage_unavailable");
  const now = Date.now();
  const claim = await table()
    .update({ lease_id: leaseId, lease_until: iso(now + WALLET_INCREMENTAL_LEASE_MS) })
    .eq("scope_id", scope)
    .lte("lease_until", iso(now))
    .select("checkpoint")
    .abortSignal(signal)
    .maybeSingle();
  if (claim.error) throw new Error("checkpoint_lease_failed");
  if (!claim.data) return null;
  let checkpoint = claim.data.checkpoint;
  const store: WalletIncrementalCheckpointStore = {
    load: async () => checkpoint,
    compareAndSwap: async (revision, next) => {
      const write = await table()
        .update({ revision: next.revision, checkpoint: next as unknown as Json })
        .eq("scope_id", scope)
        .eq("revision", revision ?? -1)
        .eq("lease_id", leaseId)
        .gt("lease_until", iso(Date.now()))
        .select("revision")
        .abortSignal(signal)
        .maybeSingle();
      if (write.error) throw new Error("checkpoint_write_failed");
      if (!write.data) return false;
      checkpoint = next as unknown as Json;
      return true;
    },
  };
  return store;
}

function createSink(
  db: CloudDb,
  leaseId: string,
  trace: Map<string, Trace>,
  crossPageIssues: Set<string>,
): WalletIncrementalSink {
  return {
    async append(rows, { signal, providerPageTruncated, lane }) {
      const receipt = await db
        .rpc("wallet_append_incremental_page", {
          p_scope: scope,
          p_lease: leaseId,
          p_rows: rows.map(({ key, trade }) => ({
            fill_key: key,
            address: trade.proxy_wallet.toLowerCase(),
            transaction_hash: trade.transaction_hash.toLowerCase(),
            condition_id: trade.condition_id.toLowerCase(),
            token_id: trade.token_id || null,
            side: trade.side,
            outcome_index: trade.outcome_index,
            outcome: trade.outcome,
            size: trade.size,
            price: trade.price,
            event_at: trade.timestamp,
            log_index: trade.log_index ?? null,
            block_number: trade.block_number ?? null,
            fee: trade.fee ?? null,
            observed_at: trade.receivedAt,
            observed_latency_ms: trade.observedLatencyMs,
            metadata: {
              source_id: trade.source_id,
              source_url: trade.source_url,
              fetched_at: trade.fetched_at,
            },
          })),
        })
        .abortSignal(signal);
      if (receipt.error || !receipt.data) throw new Error("incremental_append_failed");
      const confirmed = new Map(receipt.data.map((row) => [row.fill_key, row]));
      if (confirmed.size !== rows.length || rows.some(({ key }) => !confirmed.has(key)))
        throw new Error("incremental_append_receipt_mismatch");
      for (const { key, trade } of rows) {
        const persisted = confirmed.get(key)!;
        trace.set(key, {
          hash: trade.transaction_hash,
          fillKey: key,
          tradeId: persisted.trade_id,
          eventAt: trade.timestamp,
          observedAt: persisted.received_at,
          ingestedAt: persisted.created_at,
          processedAt: null,
          outcome: "processing_pending",
          alertIds: [],
          inserted: persisted.inserted || trace.get(key)?.inserted === true,
          crossPageHistory: "not_applicable",
          lane: trace.get(key)?.lane === "head" || lane === "head" ? "head" : lane ?? "unknown",
        });
      }

      const grouped = new Map<string, WalletIncrementalRow[]>();
      for (const row of rows) {
        const walletId = confirmed.get(row.key)!.wallet_id;
        const prior = grouped.get(walletId);
        if (prior) prior.push(row);
        else grouped.set(walletId, [row]);
      }
      const alertIds = new Map<string, string[]>();
      const alerts: Database["public"]["Tables"]["trade_anomalies"]["Insert"][] = [];
      for (const [walletId, observed] of grouped) {
        const evidence = observed.map(({ key, trade }) => ({
          ...trade,
          id: walletTradeKey({
            ...trade,
            token_id: trade.token_id || null,
            wallet_id: walletId,
            log_index: trade.log_index ?? null,
          }),
          wallet_id: walletId,
          size: Number(trade.size),
          price: Number(trade.price),
          providerKey: key,
        }));
        const candidates = buildWalletMovementAlerts(evidence, Date.now(), !!providerPageTruncated);
        const keys = new Map(evidence.map((row) => [row.id, row.providerKey]));
        for (const candidate of candidates) {
          const id = await anomalyEvidenceId(
            walletId,
            candidate.conditionId,
            candidate.kind,
            candidate.evidenceKeys,
          );
          alerts.push({
            id,
            wallet_id: walletId,
            condition_id: candidate.conditionId,
            anomaly_type: candidate.anomalyType,
            score: candidate.score,
            details: candidate.details,
          });
          for (const key of candidate.evidenceKeys) {
            const fillKey = keys.get(key)!;
            alertIds.set(fillKey, [...(alertIds.get(fillKey) ?? []), id]);
          }
        }
      }
      // Side switches may span two provider pages or two cron rounds. Query the
      // *persisted* five-minute ledger around newly recorded fills, not merely
      // the present provider response. The RPC above has already acknowledged
      // each fill, so this query can safely include current and preceding pages.
      // Use acknowledged page IDs even on replay. If the earlier attempt wrote
      // fills but failed before alerts/checkpoint, classification must retry;
      // the deterministic anomaly ID and ON CONFLICT make this idempotent.
      const activePageIds = new Set(receipt.data.map((row) => row.trade_id));
      if (activePageIds.size) {
        // Additional alert enrichment is best-effort. An unavailable ledger
        // must not trap already persisted fills in an endless checkpoint replay.
        // Report reduced evidence coverage instead of silently calling it live.
        try {
          const crossPageAlerts: typeof alerts = [];
          const crossPageAlertIds = new Map<string, string[]>();
          const times = rows.map(({ trade }) => Date.parse(trade.timestamp));
          if (times.some((at) => !Number.isFinite(at))) throw new Error("cross_page_trade_time_invalid");
          // History can arrive out of event-time order: a backfilled SALE may
          // arrive after a later BUY was already stored. Read both directions.
          const earliest = Math.min(...times) - 5 * 60_000;
          const latest = Math.min(Date.now(), Math.max(...times) + 5 * 60_000);
          const affectedWallets = [...grouped.keys()];
          const affectedConditions = [...new Set(rows.map(({ trade }) => trade.condition_id.toLowerCase()))];
          const history = await db
            .from("wallet_trades")
            .select("id,wallet_id,condition_id,transaction_hash,outcome_index,outcome,side,size,price,value_usd,timestamp,received_at,created_at")
            .in("wallet_id", affectedWallets)
            .in("condition_id", affectedConditions)
            .gte("timestamp", iso(earliest))
            .lte("timestamp", iso(latest))
            .order("timestamp", { ascending: true })
            .limit(1001)
            .abortSignal(signal);
          if (history.error || !history.data)
            throw new Error("cross_page_history_unavailable");
          const capped = history.data.length > 1000;
          for (const { key } of rows)
            trace.get(key)!.crossPageHistory = capped ? "capped" : "checked";
          if (!capped) {
            const allHistory = history.data.map((trade) => ({
              ...trade,
              size: Number(trade.size),
              price: Number(trade.price),
            })) as RecordedSwitchTrade[];
            const currentTradeIds = new Set(receipt.data.map((row) => row.trade_id));
            const switches = findRecordedCrossPageSwitches(
              allHistory, currentTradeIds, activePageIds, Date.now(),
            );
            const fillByTradeId = new Map(receipt.data.map((row) => [row.trade_id, row.fill_key]));
            for (const entry of switches) {
              const id = await anomalyEvidenceId(
                entry.walletId, entry.conditionId, "side-switch", entry.tradeIds,
              );
              const score = Math.round(
                (100 * entry.observedUsd) / (entry.observedUsd + DEFAULT_LARGE_TRADE_USD),
              );
              crossPageAlerts.push({
                id,
                wallet_id: entry.walletId,
                condition_id: entry.conditionId,
                anomaly_type: "position_change",
                score,
                details: {
                  scoreVersion: WALLET_MOVEMENT_SCORE_VERSION,
                  movementKind: "side-switch",
                  referenceUsd: DEFAULT_LARGE_TRADE_USD,
                  movementUsd: entry.observedUsd,
                  soldOutcomeIndex: entry.soldOutcomeIndex,
                  boughtOutcomeIndex: entry.boughtOutcomeIndex,
                  soldOutcome: entry.soldOutcome,
                  boughtOutcome: entry.boughtOutcome,
                  soldUsd: entry.soldUsd,
                  boughtUsd: entry.boughtUsd,
                  soldShares: entry.soldShares,
                  boughtShares: entry.boughtShares,
                  soldWeightedPrice: entry.soldWeightedPrice,
                  boughtWeightedPrice: entry.boughtWeightedPrice,
                  observedSoldBeforeShares: entry.observedSoldBeforeShares,
                  observedSoldAfterShares: entry.observedSoldAfterShares,
                  observedBoughtBeforeShares: entry.observedBoughtBeforeShares,
                  observedBoughtAfterShares: entry.observedBoughtAfterShares,
                  observedWindowStart: entry.observedWindowStart,
                  balanceEvidenceScope: "bounded_recorded_window_not_full_inventory",
                  quantityScope: "observed_fills_only",
                  soldAt: entry.soldAt,
                  boughtAt: entry.boughtAt,
                  firstTradeAt: entry.soldAt,
                  lastTradeAt: entry.boughtAt,
                  totalVolume: entry.soldUsd + entry.boughtUsd,
                  intervalSeconds: entry.intervalSeconds,
                  tradeCount: entry.tradeIds.length,
                  transactionCount: entry.transactionHashes.length,
                  transactionHashes: entry.transactionHashes,
                  tradeIds: entry.tradeIds,
                  evidenceScope: "observed_persisted_five_minute_window",
                  providerPageTruncated: !!providerPageTruncated,
                  incompletePositionHistory: true,
                  explanation: "Venda de um resultado seguida de compra do oposto, observadas no ledger em páginas diferentes. Não comprova liquidação ou manipulação.",
                },
              });
              for (const tradeId of entry.pageEvidenceIds) {
                const fillKey = fillByTradeId.get(tradeId);
                if (fillKey) crossPageAlertIds.set(
                  fillKey, [...(crossPageAlertIds.get(fillKey) ?? []), id],
                );
              }
            }
          }
          // Publish enrichment atomically: a failed lookup/classifier must not
          // leave half an event attached to an otherwise valid provider page.
          alerts.push(...crossPageAlerts);
          for (const [fillKey, ids] of crossPageAlertIds)
            alertIds.set(fillKey, [...(alertIds.get(fillKey) ?? []), ...ids]);
        } catch (error) {
          const reason = error instanceof Error && /^cross_page_[a-z_]+$/.test(error.message)
            ? error.message : "cross_page_classifier_unavailable";
          crossPageIssues.add(reason);
          for (const { key } of rows)
            trace.get(key)!.crossPageHistory = "unavailable";
        }
      }
      // A failed alert write keeps the page pending, and the fill receipts are safe to replay.
      if (alerts.length) {
        const saved = await db
          .from("trade_anomalies")
          .upsert([...new Map(alerts.map((row) => [row.id, row])).values()], {
            onConflict: "id",
            ignoreDuplicates: true,
          })
          .abortSignal(signal);
        if (saved.error) throw new Error("incremental_alert_append_failed");
      }
      const processedAt = iso(Date.now());
      for (const { key, trade } of rows) {
        const approved = alertIds.get(key) ?? [];
        const record = trace.get(key)!;
        record.processedAt = processedAt;
        record.alertIds = approved;
        record.outcome = approved.length
          ? "alert_recorded"
          : Number(trade.size) * Number(trade.price) < DEFAULT_LARGE_TRADE_USD
            ? "below_reference"
            : "no_confirmed_pattern";
      }
      return { acknowledgedKeys: [...confirmed.keys()] };
    },
  };
}

export function collectorLatencyByLane(traces: Trace[]) {
  const distribution = (values: number[]) => {
    const sorted = values.filter((n) => Number.isFinite(n) && n >= 0).sort((a, b) => a - b);
    const at = (q: number) => sorted[Math.ceil(sorted.length * q) - 1] ?? null;
    return { n: sorted.length, p50: at(0.5), p95: at(0.95) };
  };
  const delta = (end: string | null, start: string) =>
    end == null ? NaN : Date.parse(end) - Date.parse(start);
  return {
    sourceMs: distribution(traces.map((row) => delta(row.observedAt, row.eventAt))),
    headSourceMs: distribution(traces.filter(row => row.lane === "head").map(row => delta(row.observedAt, row.eventAt))),
    historySourceMs: distribution(traces.filter(row => row.lane === "history").map(row => delta(row.observedAt, row.eventAt))),
    ingestionMs: distribution(traces.map((row) => delta(row.ingestedAt, row.observedAt))),
    processingMs: distribution(traces.map((row) => delta(row.processedAt, row.ingestedAt))),
  };
}

export async function runWalletIncrementalCloud(
  baseDb: SupabaseClient<Database>,
  conditions: string[],
  options: { nativeScope?: boolean } = {},
) {
  const db = baseDb as unknown as CloudDb;
  const started = Date.now();
  const signal = AbortSignal.timeout(budgetMs);
  const leaseId = randomUUID();
  const trace = new Map<string, Trace>();
  const crossPageIssues = new Set<string>();
  let runId: string | undefined;
  let release = false;
  let requestCount = 0,
    headRequests = 0,
    historyRequests = 0,
    acknowledged = 0,
    checkpointRevision: number | null = null,
    pendingPages = 0,
    historyJobs = 0;
  let status: "success" | "partial" | "error" | "deferred" = "error";
  let reportedIssues: string[] = [];
  try {
    const store = await acquire(db, leaseId, signal);
    if (!store) return { status: "deferred" as const, reason: "incremental_lease_busy" };
    release = true;
    const start = await db
      .from("wallet_sync_runs")
      .insert({
        run_started_at: iso(started),
        metadata: { mode: "incremental", status: "running" },
      })
      .select("id")
      .abortSignal(signal)
      .single();
    if (start.error || !start.data) throw new Error("incremental_run_log_unavailable");
    runId = start.data.id;
    const raw = await store.load();
    const previous =
      raw == null ? null : validateWalletIncrementalCheckpoint(raw, scope, checkpointConfig);
    const newConditions = conditions.filter((id) => !previous?.markets[id]);
    if (newConditions.length && !options.nativeScope) {
      const { games, errors } = await loadActiveCs2Markets(7, started + budgetMs);
      if (errors.length || newConditions.some((id) => !games.some((game) => game.marketId === id)))
        throw new Error("incremental_unverified_cs2_conditions");
    }
    // A market removed from the pilot still gets a chance to flush a stored page.
    const pending = Object.entries(previous?.markets ?? {})
      .filter(([, market]) => market.pending)
      .map(([id]) => id);
    const controller = new WalletIncrementalController({
      scopeId: scope,
      conditionIds: [...new Set([...pending, ...conditions])],
      config: { ...checkpointConfig, maxRequestsPerRound: options.nativeScope?16:checkpointConfig.maxRequestsPerRound,
        maxRoundMs: Math.max(1, started + budgetMs - Date.now()) },
      store,
      sink: createSink(db, leaseId, trace, crossPageIssues),
      shouldFetch: (conditionId) => conditions.includes(conditionId),
      fetchPage: async (request) => {
        const page = await fetchWalletIncrementalPage(request);
        const items = page.items.filter((trade) => Number(trade.price) > 0);
        return {
          ...page,
          items,
          invalidRows: (page.invalidRows ?? 0) + page.items.length - items.length,
        };
      },
    });
    const round = await controller.runRound({ signal });
    requestCount = round.requests;
    headRequests = round.headRequests;
    historyRequests = round.historyRequests;
    acknowledged = round.acknowledgedTrades;
    checkpointRevision = round.checkpoint?.revision ?? null;
    for (const market of Object.values(round.checkpoint?.markets ?? {})) {
      if (market.pending) pendingPages++;
      historyJobs += market.history.length;
    }
    reportedIssues = round.issues;
    status =
      round.status === "error" || round.status === "conflict"
        ? "error"
        : round.status === "deferred" && !acknowledged
          ? "deferred"
          : round.status === "partial" || reportedIssues.length
            ? "partial"
            : "success";
  } catch (error) {
    reportedIssues.push(error instanceof Error ? error.message : "incremental_run_failed");
  } finally {
    if (release)
      await db
        .from("wallet_incremental_checkpoints")
        .update({
          lease_id: null,
          lease_until: iso(0),
        })
        .eq("scope_id", scope)
        .eq("lease_id", leaseId)
        .abortSignal(AbortSignal.timeout(2_000));
  }
  const rows = [...trace.values()];
  const inserted = rows.filter((row) => row.inserted);
  const crossPageChecked = rows.filter((row) => row.crossPageHistory === "checked").length;
  const crossPageCapped = rows.filter((row) => row.crossPageHistory === "capped").length;
  const crossPageUnavailable = rows.filter((row) => row.crossPageHistory === "unavailable").length;
  for (const issue of crossPageIssues)
    if (!reportedIssues.includes(issue)) reportedIssues.push(issue);
  if (crossPageUnavailable && status === "success") status = "partial";
  if (crossPageCapped) {
    if (!reportedIssues.includes("cross_page_history_capped"))
      reportedIssues.push("cross_page_history_capped");
    if (status === "success") status = "partial";
  }
  const summary = {
    status,
    ...(!runId && reportedIssues.length ? { reason: reportedIssues[0] } : {}),
    runId: runId ?? null,
    requestCount,
    headRequests,
    historyRequests,
    acknowledged,
    checkpointRevision,
    pendingPages,
    historyJobs,
    tradesInserted: inserted.length,
    tradesReplayed: rows.length - inserted.length,
    crossPageChecked,
    crossPageCapped,
    crossPageUnavailable,
    latency: collectorLatencyByLane(inserted),
    terminalAvailability: "not_observed" as const,
  };
  if (runId) {
    const finished = await db
      .from("wallet_sync_runs")
      .update({
        run_completed_at: iso(Date.now()),
        duration_ms: Date.now() - started,
        trades_inserted: summary.tradesInserted,
        trades_skipped: summary.tradesReplayed,
        error_count: reportedIssues.length,
        metadata: {
          ...summary,
          mode: "incremental",
          marketsAvailable: conditions.length,
          tradesReceived: rows.length,
          issues: reportedIssues.slice(0, 12),
          traces: rows.slice(0, 12),
          fillDecisions: rows
            .filter((row) => row.inserted || row.alertIds.length > 0)
            .map((row) => ({ tradeId: row.tradeId, outcome: row.outcome, alertIds: row.alertIds })),
          alertDecisions: {
            approved: rows.filter((row) => row.outcome === "alert_recorded").length,
            belowReference: rows.filter((row) => row.outcome === "below_reference").length,
            insufficient: rows.filter((row) => row.outcome === "no_confirmed_pattern").length,
            pending: rows.filter((row) => row.outcome === "processing_pending").length,
          },
        },
      })
      .eq("id", runId)
      .abortSignal(AbortSignal.timeout(2_000));
    if (finished.error)
      return { ...summary, status: "error" as const, reason: "incremental_run_log_unavailable" };
  }
  // Optional notification bridge. The wallet ledger and checkpoint are already
  // committed: a notification outage must not replay or reverse those writes.
  // Existing managed wallet-sync cadence drives this; never add an Actions cron.
  if ((status === "success" || status === "partial") &&
      process.env.TERMINAL_WALLET_NOTIFICATIONS_ENABLED === "true") {
    try {
      const { deliverTerminalWalletNotifications } = await import("./terminal-alert-delivery.server");
      await deliverTerminalWalletNotifications(
        db as unknown as SupabaseClient<Database>,
        Date.now(),
        AbortSignal.timeout(3_000),
      );
    } catch (error) {
      console.warn("terminal_notice_delivery_deferred", error instanceof Error ? error.message : "unknown");
    }
  }
  return summary;
}
