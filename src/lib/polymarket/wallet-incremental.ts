/**
 * Explicit, bounded collection rounds. Importing/constructing this controller
 * starts no timer, service, database write or network request. Hosts supply an
 * atomic checkpoint CAS and an idempotent append sink; this module has no store.
 * A 5s target is scheduling intent, subject to budgets/backoff/source latency.
 */
import {
  fetchTradesByCondition,
  parseTradesResponse,
  validateConditionId,
  walletEngineTradeKey,
  type EngineTrade,
  type PaginatedResult,
} from "./wallet-engine";

export type WalletIncrementalRow = { key: string; trade: EngineTrade };
export type WalletIncrementalFetchRequest = {
  conditionId: string;
  cursor: string | null;
  signal: AbortSignal;
  deadlineMs: number;
};
export type WalletIncrementalFetch = (
  request: WalletIncrementalFetchRequest,
) => Promise<PaginatedResult<EngineTrade>>;
export interface WalletIncrementalCheckpointStore {
  load(): Promise<unknown | null>;
  /** Must atomically reject a different revision; null means create-if-absent. */
  compareAndSwap(
    expectedRevision: number | null,
    next: WalletIncrementalCheckpoint,
  ): Promise<boolean>;
}
export interface WalletIncrementalSink {
  /** Acknowledgement means durable append OR an already durable identical key.
   * Partial acknowledgements leave the entire pending page for idempotent replay.
   */
  append(
    rows: readonly WalletIncrementalRow[],
    context: { signal: AbortSignal; providerPageTruncated?: boolean; lane?: "head" | "history" },
  ): Promise<{ acknowledgedKeys: readonly string[] }>;
}
export type WalletIncrementalConfig = {
  targetPollMs?: number;
  maxConcurrent?: number;
  maxRequestsPerRound?: number;
  maxRequestsPerMinute?: number;
  maxRoundMs?: number;
  maxBackfillJobs?: number;
  maxCursorsPerJob?: number;
  maxPageRows?: number;
  maxCheckpointBytes?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  /** Enable overlap stopping only when newest-first source ordering is verified. */
  newestFirst?: boolean;
};
const DEFAULTS: Required<WalletIncrementalConfig> = {
  targetPollMs: 5_000,
  maxConcurrent: 2,
  maxRequestsPerRound: 4,
  maxRequestsPerMinute: 60,
  maxRoundMs: 4_000,
  maxBackfillJobs: 16,
  maxCursorsPerJob: 128,
  maxPageRows: 100,
  maxCheckpointBytes: 8_000_000,
  baseBackoffMs: 5_000,
  maxBackoffMs: 300_000,
  newestFirst: false,
};
type HistoryJob = { id: number; cursor: string; stopKeys: string[]; visited: string[] };
type PendingPage = {
  lane: "head" | "history";
  requestCursor: string | null;
  jobId: number | null;
  rows: WalletIncrementalRow[];
  nextCursor: string | null;
  hasMore: boolean;
  completion: NonNullable<PaginatedResult<EngineTrade>["completion"]>;
  fetchedAt: number;
  invalidRows: number;
};
export type WalletIncrementalMarketCheckpoint = {
  headKeys: string[];
  headDueAt: number;
  history: HistoryJob[];
  /** Exhaustion of this endpoint/query only; never lifetime financial coverage. */
  sourceHistoryExhausted: boolean;
  nextJobId: number;
  preferHistory: boolean;
  failures: number;
  retryAt: number;
  gaps: string[];
  pending: PendingPage | null;
};
export type WalletIncrementalCheckpoint = {
  version: 1;
  revision: number;
  scopeId: string;
  nextMarketIndex: number;
  rateWindowStart: number;
  requestsInWindow: number;
  blockedUntil: number;
  markets: Record<string, WalletIncrementalMarketCheckpoint>;
};
export type WalletIncrementalRound = {
  status: "idle" | "progress" | "partial" | "deferred" | "conflict" | "error";
  requests: number;
  headRequests: number;
  historyRequests: number;
  /** Per-round acknowledgements, including safe replay; not newly inserted trades. */
  acknowledgedTrades: number;
  issues: string[];
  nextPollAt: number | null;
  checkpoint: WalletIncrementalCheckpoint | null;
};
export type WalletIncrementalOptions = {
  scopeId: string;
  conditionIds: readonly string[];
  store: WalletIncrementalCheckpointStore;
  sink: WalletIncrementalSink;
  fetchPage?: WalletIncrementalFetch;
  shouldFetch?: (conditionId: string) => boolean;
  now?: () => number;
  config?: WalletIncrementalConfig;
};

/** One HTTP attempt/page, so the controller's reservation equals API requests. */
export const fetchWalletIncrementalPage: WalletIncrementalFetch = (request) =>
  fetchTradesByCondition(request.conditionId, {
    startCursor: request.cursor,
    signal: request.signal,
    deadlineMs: request.deadlineMs,
    timeoutMs: Math.max(1, request.deadlineMs - Date.now()),
    maxPages: 1,
    retryAttempts: 1,
  });

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const distinct = (values: readonly string[]) => [...new Set(values)];
const integer = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const cursor = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 8192;
const strings = (value: unknown, max: number): value is string[] =>
  Array.isArray(value) &&
  value.length <= max &&
  value.every((item) => typeof item === "string" && item.length <= 4096);
const completionStates = new Set([
  "complete",
  "page_limit",
  "partial_error",
  "cursor_loop",
  "unknown",
]);

function normalizeRows(
  items: unknown,
  conditionId: string,
  maxRows: number,
): WalletIncrementalRow[] {
  if (!Array.isArray(items) || items.length > maxRows) throw new Error("page_row_limit_or_shape");
  const parsed = parseTradesResponse({ data: items });
  if (parsed.length !== items.length) throw new Error("page_trade_validation_failed");
  const rows = new Map<string, WalletIncrementalRow>();
  for (let index = 0; index < parsed.length; index++) {
    const trade = parsed[index]!;
    const raw = items[index] as EngineTrade;
    if (
      trade.condition_id.toLowerCase() !== conditionId ||
      !Number.isFinite(Number(trade.size)) ||
      Number(trade.size) <= 0 ||
      !Number.isFinite(Number(trade.price)) ||
      Number(trade.price) < 0 ||
      Number(trade.price) > 1 ||
      (trade.log_index != null && !integer(trade.log_index)) ||
      (trade.block_number != null && !integer(trade.block_number)) ||
      ![raw.source_id, raw.source_url, raw.fetched_at, raw.receivedAt].every(
        (value) => typeof value === "string" && value.length > 0,
      ) ||
      !Number.isFinite(Date.parse(raw.fetched_at)) ||
      !Number.isFinite(Date.parse(raw.receivedAt)) ||
      (raw.observedLatencyMs != null && !Number.isFinite(raw.observedLatencyMs))
    )
      throw new Error("page_scope_or_provenance_invalid");
    const normalized: EngineTrade = {
      ...trade,
      source_id: raw.source_id,
      source_url: raw.source_url,
      fetched_at: raw.fetched_at,
      receivedAt: raw.receivedAt,
      observedLatencyMs: raw.observedLatencyMs ?? null,
    };
    const key = walletEngineTradeKey(normalized);
    rows.set(key, { key, trade: normalized });
  }
  return [...rows.values()];
}
function emptyMarket(now: number): WalletIncrementalMarketCheckpoint {
  return {
    headKeys: [],
    headDueAt: now,
    history: [],
    sourceHistoryExhausted: false,
    nextJobId: 0,
    preferHistory: false,
    failures: 0,
    retryAt: 0,
    gaps: [],
    pending: null,
  };
}

/** Validate the whole checkpoint before applying any recovered state. */
export function validateWalletIncrementalCheckpoint(
  raw: unknown,
  scopeId: string,
  config: WalletIncrementalConfig = {},
): WalletIncrementalCheckpoint {
  const limits = { ...DEFAULTS, ...config };
  if (!raw || typeof raw !== "object" || JSON.stringify(raw).length > limits.maxCheckpointBytes)
    throw new Error("checkpoint_invalid_or_oversized");
  const state = raw as WalletIncrementalCheckpoint;
  if (
    state.version !== 1 ||
    state.scopeId !== scopeId ||
    !integer(state.revision) ||
    !integer(state.nextMarketIndex) ||
    !integer(state.rateWindowStart) ||
    !integer(state.requestsInWindow) ||
    !integer(state.blockedUntil) ||
    !state.markets ||
    typeof state.markets !== "object" ||
    Array.isArray(state.markets) ||
    Object.keys(state.markets).length > 1000
  )
    throw new Error("checkpoint_schema_or_scope_invalid");
  for (const [conditionId, market] of Object.entries(state.markets)) {
    if (
      !validateConditionId(conditionId) ||
      conditionId !== conditionId.toLowerCase() ||
      !market ||
      !strings(market.headKeys, limits.maxPageRows) ||
      !integer(market.headDueAt) ||
      !Array.isArray(market.history) ||
      market.history.length > limits.maxBackfillJobs ||
      !integer(market.nextJobId) ||
      typeof market.preferHistory !== "boolean" ||
      !integer(market.failures) ||
      !integer(market.retryAt) ||
      !strings(market.gaps, 32) ||
      typeof market.sourceHistoryExhausted !== "boolean"
    )
      throw new Error("checkpoint_market_invalid");
    const ids = new Set<number>();
    for (const job of market.history) {
      if (
        !job ||
        !integer(job.id) ||
        ids.has(job.id) ||
        !cursor(job.cursor) ||
        !strings(job.stopKeys, limits.maxPageRows) ||
        job.id >= market.nextJobId ||
        !Array.isArray(job.visited) ||
        job.visited.length > limits.maxCursorsPerJob ||
        !job.visited.every(cursor)
      )
        throw new Error("checkpoint_history_invalid");
      ids.add(job.id);
    }
    if (market.pending !== null) {
      const pending = market.pending;
      if (
        !pending ||
        !["head", "history"].includes(pending.lane) ||
        (pending.requestCursor !== null && !cursor(pending.requestCursor)) ||
        (pending.nextCursor !== null && !cursor(pending.nextCursor)) ||
        !integer(pending.fetchedAt) ||
        !integer(pending.invalidRows) ||
        typeof pending.hasMore !== "boolean" ||
        !completionStates.has(pending.completion) ||
        (pending.lane === "head" && (pending.requestCursor !== null || pending.jobId !== null)) ||
        (pending.lane === "history" &&
          (!integer(pending.jobId) ||
            !ids.has(pending.jobId) ||
            market.history.find((job) => job.id === pending.jobId)?.cursor !==
              pending.requestCursor))
      )
        throw new Error("checkpoint_pending_invalid");
      const normalized = normalizeRows(
        pending.rows.map((row) => row.trade),
        conditionId,
        limits.maxPageRows,
      );
      if (
        normalized.length !== pending.rows.length ||
        normalized.some((row, index) => row.key !== pending.rows[index]?.key)
      )
        throw new Error("checkpoint_pending_fingerprint_invalid");
    }
  }
  return clone(state);
}

class CheckpointConflict extends Error {}
function bounded<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const aborted = () => reject(new Error("round_aborted_or_budget_exhausted"));
    if (signal.aborted) {
      void work.catch(() => {});
      aborted();
      return;
    }
    signal.addEventListener("abort", aborted, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener("abort", aborted);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", aborted);
        reject(error);
      },
    );
  });
}
type Task = {
  conditionId: string;
  lane: "head" | "history";
  requestCursor: string | null;
  jobId: number | null;
};

export class WalletIncrementalController {
  private readonly config: Required<WalletIncrementalConfig>;
  private readonly conditionIds: string[];
  private readonly now: () => number;
  private readonly fetchPage: WalletIncrementalFetch;
  private busy = false;

  constructor(private readonly options: WalletIncrementalOptions) {
    this.config = { ...DEFAULTS, ...options.config };
    if (!options.scopeId?.trim() || options.scopeId.length > 200)
      throw new Error("scope_id_invalid");
    this.conditionIds = distinct(options.conditionIds.map((id) => id.toLowerCase()));
    if (
      !this.conditionIds.length ||
      this.conditionIds.length > 1000 ||
      !this.conditionIds.every(validateConditionId)
    )
      throw new Error("condition_ids_invalid");
    for (const [key, value] of Object.entries(this.config)) {
      if (key !== "newestFirst" && (!Number.isSafeInteger(value) || Number(value) < 1))
        throw new Error(`config_invalid:${key}`);
    }
    if (
      typeof this.config.newestFirst !== "boolean" ||
      this.config.targetPollMs < 5_000 ||
      this.config.maxBackoffMs < this.config.baseBackoffMs
    )
      throw new Error("config_interval_or_backoff_invalid");
    this.now = options.now ?? Date.now;
    this.fetchPage = options.fetchPage ?? fetchWalletIncrementalPage;
  }

  async runRound(options: { signal?: AbortSignal } = {}): Promise<WalletIncrementalRound> {
    const result: WalletIncrementalRound = {
      status: "idle",
      requests: 0,
      headRequests: 0,
      historyRequests: 0,
      acknowledgedTrades: 0,
      issues: [],
      nextPollAt: null,
      checkpoint: null,
    };
    if (this.busy) return { ...result, status: "deferred", issues: ["round_already_running"] };
    this.busy = true;
    const controller = new AbortController();
    const onAbort = () => controller.abort(options.signal?.reason);
    if (options.signal?.aborted) onAbort();
    else options.signal?.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), this.config.maxRoundMs);
    const signal = controller.signal,
      deadlineMs = this.now() + this.config.maxRoundMs;
    let checkpoint: WalletIncrementalCheckpoint | null = null;
    const assertBudget = () => {
      if (signal.aborted || this.now() >= deadlineMs)
        throw new Error("round_aborted_or_budget_exhausted");
    };
    const update = async (mutate: (next: WalletIncrementalCheckpoint) => void) => {
      assertBudget();
      const next = clone(checkpoint!);
      mutate(next);
      next.revision++;
      validateWalletIncrementalCheckpoint(next, this.options.scopeId, this.config);
      const accepted = await bounded(
        this.options.store.compareAndSwap(checkpoint!.revision, next),
        signal,
      );
      if (!accepted) throw new CheckpointConflict("checkpoint_revision_conflict");
      checkpoint = next;
    };
    const fail = async (conditionId: string, error: unknown, gap?: string) => {
      const detail = error instanceof Error ? error.message : String(error);
      result.issues.push(`${conditionId}:${detail}`);
      const provider = error as { retryAtMs?: unknown; status?: unknown } | null;
      await update((next) => {
        const market = next.markets[conditionId]!;
        market.failures = Math.min(30, market.failures + 1);
        const localDelay = Math.min(
          this.config.maxBackoffMs,
          this.config.baseBackoffMs * 2 ** (market.failures - 1),
        );
        market.retryAt = Math.max(
          this.now() + localDelay,
          integer(provider?.retryAtMs) ? provider.retryAtMs : 0,
        );
        if (provider?.status === 429)
          next.blockedUntil = Math.max(next.blockedUntil, market.retryAt);
        if (gap) market.gaps = distinct([...market.gaps, gap]);
      });
    };
    const finishPending = async (conditionId: string) => {
      const pending = checkpoint!.markets[conditionId]!.pending;
      if (!pending) return;
      assertBudget();
      const reply = pending.rows.length
        ? await bounded(
            this.options.sink.append(clone(pending.rows), {
              signal,
              providerPageTruncated: pending.hasMore || pending.invalidRows > 0,
              lane: pending.lane,
            }),
            signal,
          )
        : { acknowledgedKeys: [] };
      const acknowledgements = new Set(reply.acknowledgedKeys);
      if (
        !Array.isArray(reply.acknowledgedKeys) ||
        acknowledgements.size !== pending.rows.length ||
        pending.rows.some((row) => !acknowledgements.has(row.key))
      )
        throw new Error("append_not_fully_acknowledged");
      assertBudget();
      await update((next) =>
        this.applyAcknowledgedPage(next.markets[conditionId]!, pending, this.now()),
      );
      result.acknowledgedTrades += pending.rows.length;
    };
    try {
      assertBudget();
      const raw = await bounded(this.options.store.load(), signal);
      if (raw == null) {
        checkpoint = {
          version: 1,
          revision: 0,
          scopeId: this.options.scopeId,
          nextMarketIndex: 0,
          rateWindowStart: this.now(),
          requestsInWindow: 0,
          blockedUntil: 0,
          markets: Object.fromEntries(this.conditionIds.map((id) => [id, emptyMarket(this.now())])),
        };
        if (!(await bounded(this.options.store.compareAndSwap(null, clone(checkpoint)), signal)))
          throw new CheckpointConflict("checkpoint_create_conflict");
      } else
        checkpoint = validateWalletIncrementalCheckpoint(raw, this.options.scopeId, this.config);
      // Prune markets that left the selection and hold no pending page (7x NEXT, 2026-11-23): the checkpoint
      // kept every market the rotation ever visited, reached the size cap and every round failed with
      // checkpoint_invalid_or_oversized. A market that comes back starts a fresh head read; the ledger
      // fingerprint keeps the append idempotent, so nothing is duplicated.
      const stale = Object.keys(checkpoint.markets).filter(
        (id) => !this.conditionIds.includes(id) && !checkpoint!.markets[id]!.pending,
      );
      if (stale.length || this.conditionIds.some((id) => !checkpoint!.markets[id]))
        await update((next) => {
          for (const id of stale) delete next.markets[id];
          for (const id of this.conditionIds) next.markets[id] ??= emptyMarket(this.now());
        });
      // Pending page is a write-ahead record. Recover it before issuing more API work.
      for (const conditionId of this.rotatedIds(checkpoint)) {
        const market = checkpoint.markets[conditionId]!;
        if (!market.pending || market.retryAt > this.now()) continue;
        try {
          await finishPending(conditionId);
        } catch (error) {
          if (error instanceof CheckpointConflict || signal.aborted) throw error;
          await fail(conditionId, error, "append_pending");
        }
      }
      while (result.requests < this.config.maxRequestsPerRound) {
        assertBudget();
        const now = this.now();
        if (checkpoint.blockedUntil > now) {
          result.status = "deferred";
          break;
        }
        if (now - checkpoint.rateWindowStart >= 60_000)
          await update((next) => {
            next.rateWindowStart = now;
            next.requestsInWindow = 0;
          });
        const remaining = Math.min(
          this.config.maxConcurrent,
          this.config.maxRequestsPerRound - result.requests,
          this.config.maxRequestsPerMinute - checkpoint.requestsInWindow,
        );
        if (remaining <= 0) {
          result.status = "deferred";
          result.issues.push("request_budget_exhausted");
          break;
        }
        const tasks = this.selectTasks(checkpoint, remaining, now, result.requests === 0 && this.conditionIds.length > 1);
        if (!tasks.length) break;
        // Reserve requests durably before fetch: a crash cannot reset the rate budget.
        await update((next) => {
          next.requestsInWindow += tasks.length;
          const last = this.conditionIds.indexOf(tasks[tasks.length - 1]!.conditionId);
          next.nextMarketIndex = (last + 1) % this.conditionIds.length;
        });
        result.requests += tasks.length;
        result.headRequests += tasks.filter(task => task.lane === "head").length;
        result.historyRequests += tasks.filter(task => task.lane === "history").length;
        const pages = await Promise.allSettled(
          tasks.map((task) =>
            bounded(
              this.fetchPage({
                conditionId: task.conditionId,
                cursor: task.requestCursor,
                signal,
                deadlineMs,
              }),
              signal,
            ),
          ),
        );
        for (let index = 0; index < tasks.length; index++) {
          assertBudget();
          const task = tasks[index]!,
            page = pages[index]!;
          if (page.status === "rejected") {
            await fail(task.conditionId, page.reason, "fetch_failed");
            continue;
          }
          try {
            const pending = this.pendingPage(task, page.value, this.now());
            await update((next) => {
              next.markets[task.conditionId]!.pending = pending;
            });
            await finishPending(task.conditionId);
          } catch (error) {
            if (error instanceof CheckpointConflict || signal.aborted) throw error;
            await fail(
              task.conditionId,
              error,
              checkpoint.markets[task.conditionId]!.pending
                ? "append_pending"
                : "page_validation_failed",
            );
          }
        }
      }
      const gaps = this.conditionIds.flatMap((id) => checkpoint!.markets[id]!.gaps);
      const backlog = this.conditionIds.some(
        (id) => checkpoint!.markets[id]!.history.length || checkpoint!.markets[id]!.pending,
      );
      if (gaps.length || backlog || result.issues.length)
        result.status = result.status === "deferred" ? "deferred" : "partial";
      else if (result.requests || result.acknowledgedTrades) result.status = "progress";
    } catch (error) {
      result.status =
        error instanceof CheckpointConflict
          ? "conflict"
          : signal.aborted || this.now() >= deadlineMs
            ? "deferred"
            : "error";
      result.issues.push(error instanceof Error ? error.message : String(error));
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      result.checkpoint = checkpoint ? clone(checkpoint) : null;
      if (checkpoint) {
        const budgetAt =
          checkpoint.requestsInWindow >= this.config.maxRequestsPerMinute
            ? checkpoint.rateWindowStart + 60_000
            : 0;
        result.nextPollAt = Math.max(
          this.now(),
          checkpoint.blockedUntil,
          budgetAt,
          Math.min(
            ...this.conditionIds.map((id) => {
              const market = checkpoint!.markets[id];
              return market
                ? Math.max(
                    market.retryAt,
                    market.pending || market.history.length ? this.now() : market.headDueAt,
                  )
                : this.now();
            }),
          ),
        );
      }
      this.busy = false;
    }
    return result;
  }

  private rotatedIds(checkpoint: WalletIncrementalCheckpoint): string[] {
    const start = checkpoint.nextMarketIndex % this.conditionIds.length;
    return [...this.conditionIds.slice(start), ...this.conditionIds.slice(0, start)];
  }
  private selectTasks(
    checkpoint: WalletIncrementalCheckpoint, limit: number, now: number, freshFirst = false,
  ): Task[] {
    const tasks: Task[] = [];
    const chosen = new Set<string>();
    const rotated = this.rotatedIds(checkpoint);
    // The first request of a round must not be consumed by 48+ historical
    // pages while a DIFFERENT tracked condition has a head due for checking.
    // Keep the established per-condition head/history alternation and reserve
    // later requests for catch-up work so history is not abandoned.
    if (freshFirst) {
      const fresh = rotated.find(id => {
        const market = checkpoint.markets[id]!;
        return this.options.shouldFetch?.(id) !== false &&
          !market.pending && market.retryAt <= now && market.headDueAt <= now;
      });
      if (fresh) {
        tasks.push({ conditionId: fresh, lane: "head", requestCursor: null, jobId: null });
        chosen.add(fresh);
      }
    }
    if (tasks.length >= limit) return tasks;
    for (const conditionId of rotated) {
      if (chosen.has(conditionId)) continue;
      if (this.options.shouldFetch?.(conditionId) === false) continue;
      const market = checkpoint.markets[conditionId]!;
      if (market.pending || market.retryAt > now) continue;
      const dueHead = market.headDueAt <= now;
      if (!dueHead && !market.history.length) continue;
      const history = market.history[0];
      if (history && (!dueHead || market.preferHistory))
        tasks.push({
          conditionId,
          lane: "history",
          requestCursor: history.cursor,
          jobId: history.id,
        });
      else tasks.push({ conditionId, lane: "head", requestCursor: null, jobId: null });
      if (tasks.length === limit) break;
    }
    return tasks;
  }
  private pendingPage(task: Task, page: PaginatedResult<EngineTrade>, now: number): PendingPage {
    if (
      !page ||
      typeof page.hasMore !== "boolean" ||
      (page.nextCursor !== null && !cursor(page.nextCursor)) ||
      (!page.hasMore && page.nextCursor !== null)
    )
      throw new Error("page_pagination_invalid");
    const completion =
      page.hasMore && page.nextCursor == null
        ? "unknown"
        : (page.completion ?? (page.hasMore ? "page_limit" : "complete"));
    if (
      !completionStates.has(completion) ||
      (page.invalidRows != null && !integer(page.invalidRows))
    )
      throw new Error("page_completeness_invalid");
    if (
      (completion === "complete" && page.hasMore) ||
      (completion === "page_limit" && !page.hasMore)
    )
      throw new Error("page_completeness_inconsistent");
    return {
      lane: task.lane,
      requestCursor: task.requestCursor,
      jobId: task.jobId,
      rows: normalizeRows(page.items, task.conditionId, this.config.maxPageRows),
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
      completion,
      fetchedAt: now,
      invalidRows: page.invalidRows ?? 0,
    };
  }
  private applyAcknowledgedPage(
    market: WalletIncrementalMarketCheckpoint,
    page: PendingPage,
    now: number,
  ): void {
    const keys = page.rows.map((row) => row.key);
    market.pending = null;
    market.gaps = market.gaps.filter(
      (gap) => !["append_pending", "fetch_failed", "page_validation_failed"].includes(gap),
    );
    market.failures = 0;
    market.retryAt = 0;
    if (page.invalidRows || ["unknown", "partial_error", "cursor_loop"].includes(page.completion)) {
      market.gaps = distinct([
        ...market.gaps,
        page.invalidRows ? "invalid_source_rows" : page.completion,
      ]);
      market.retryAt = now + this.config.baseBackoffMs;
      // Valid rows are durable; the work cursor remains unchanged for a repaired replay.
      return;
    }
    if (page.lane === "head") {
      const previous = market.headKeys;
      const overlap = keys.some((key) => previous.includes(key));
      const newKeys = keys.some((key) => !previous.includes(key));
      market.headDueAt = now + this.config.targetPollMs;
      market.preferHistory = true;
      if (previous.length && !keys.length)
        market.gaps = distinct([...market.gaps, "empty_head_after_observations"]);
      if (keys.length || !previous.length) market.headKeys = keys;
      const needsHistory =
        page.nextCursor != null &&
        (!previous.length || (newKeys && (!overlap || !this.config.newestFirst)));
      if (previous.length && !overlap && keys.length && page.nextCursor)
        market.gaps = distinct([...market.gaps, "head_window_gap"]);
      if (needsHistory && page.nextCursor) {
        let stopKeys = this.config.newestFirst && previous.length ? previous : [];
        if (market.history.length >= this.config.maxBackfillJobs) {
          // Explicitly restart a complete source walk instead of silently dropping a gap.
          market.history = [];
          stopKeys = [];
          market.gaps = distinct([...market.gaps, "backfill_queue_limit"]);
        }
        market.history.push({
          id: market.nextJobId++,
          cursor: page.nextCursor,
          stopKeys,
          visited: [],
        });
        market.sourceHistoryExhausted = false;
      } else if (!page.hasMore && !market.history.length) market.sourceHistoryExhausted = true;
    } else {
      const job = market.history.find((work) => work.id === page.jobId);
      if (!job || job.cursor !== page.requestCursor) throw new Error("history_checkpoint_mismatch");
      const reachedBoundary =
        this.config.newestFirst && job.stopKeys.some((key) => keys.includes(key));
      if (reachedBoundary || !page.hasMore) {
        market.history = market.history.filter((work) => work.id !== job.id);
        if (!market.history.length) {
          market.sourceHistoryExhausted = true;
          market.gaps = market.gaps.filter(
            (gap) =>
              ![
                "head_window_gap",
                "backfill_queue_limit",
                "cursor_loop",
                "unknown",
                "partial_error",
                "invalid_source_rows",
              ].includes(gap),
          );
        }
      } else if (
        !page.nextCursor ||
        page.nextCursor === job.cursor ||
        job.visited.includes(page.nextCursor)
      ) {
        market.gaps = distinct([
          ...market.gaps,
          !page.nextCursor ? "continuation_missing" : "cursor_loop_or_limit",
        ]);
        market.retryAt = now + this.config.baseBackoffMs;
      } else {
        job.visited.push(job.cursor);
        if (job.visited.length > this.config.maxCursorsPerJob) {
          job.visited = job.visited.slice(-this.config.maxCursorsPerJob);
          // Continue a long walk, but disclose that older cursor cycles can no longer be proven absent.
          market.gaps = distinct([...market.gaps, "cursor_tracking_limit"]);
        }
        job.cursor = page.nextCursor;
        // Rotate historical segments as well as markets, so a long deep walk cannot starve a recent gap.
        market.history = [...market.history.filter((work) => work.id !== job.id), job];
      }
      market.preferHistory = false;
    }
  }
}
