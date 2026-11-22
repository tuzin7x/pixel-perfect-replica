/**
 * 7x Wallet Data Engine (Etapa 2B.2) — Polymarket Wallet Data Engine
 *
 * Server-side only. Coletor funcional de negociações públicas da Polymarket.
 * Alimenta descoberta automática de carteiras, watchlist manual e monitoramento ao vivo.
 *
 * Nothing here writes to the database, to a prediction model, or to any ledger (R08/R11).
 * Every returned row carries provenance (source_id, source_url, fetched_at) per R08.
 *
 * Usa as integrações já existentes de wallet-tracker.ts sempre que possível.
 */
import { join } from "node:path";
import {
  DATA_API_BASE,
  TRADES_ENDPOINT,
  ACTIVITY_ENDPOINT,
  POSITIONS_ENDPOINT,
  STATUS_ENDPOINT,
  DEFAULT_LIMIT,
  MAX_LIMIT,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_MAX_PAGES,
  DEFAULT_RETRY_ATTEMPTS,
  DEFAULT_RETRY_BACKOFF_MS,
  MAX_RETRY_BACKOFF_MS,
  STALE_DATA_AGE_MS,
  validateWalletAddress,
  validateConditionId,
  validateTokenId,
  parseTradesResponse,
  calculateLatency,
  type TradeRecord,
  type ApiResponse,
} from "./wallet-tracker";
import { validateStoredWalletAddress } from "./wallet-storage";

// Re-export for live-monitor consumption
export {
  TRADES_ENDPOINT,
  parseTradesResponse,
  calculateLatency,
  validateConditionId,
  validateWalletAddress,
  validateTokenId,
} from "./wallet-tracker";
export { validateStoredWalletAddress } from "./wallet-storage";
export type { TradeRecord } from "./wallet-tracker";

/**
 * Provenance information for all collected data.
 * Every record must carry its source information.
 */
export interface Provenance {
  source_id: string; // e.g., "polymarket-data-api-v2"
  source_url: string; // The exact URL that was queried
  fetched_at: string; // ISO 8601 timestamp when data was fetched
}

/**
 * A trade with provenance and engine-specific metadata.
 */
export interface EngineTrade extends TradeRecord, Provenance {
  receivedAt: string; // ISO 8601: when this trade was first received by the engine
  observedLatencyMs: number | null; // Time between trade timestamp and receivedAt, or null if unparseable
}

/**
 * Configuration for the wallet engine.
 */
export interface WalletEngineConfig {
  timeoutMs?: number;
  maxPages?: number;
  retryAttempts?: number;
  retryBackoffMs?: number;
  maxRetryBackoffMs?: number;
  staleDataAgeMs?: number;
  /** Cursor da API para continuar a paginação de onde a última leitura parou (polling incremental). */
  startCursor?: string | null;
  /** Optional whole-operation deadline and cancellation, including response bodies. */
  deadlineMs?: number;
  signal?: AbortSignal;
}

/**
 * Default configuration.
 */
export const DEFAULT_ENGINE_CONFIG: Required<Omit<WalletEngineConfig, "signal">> = {
  timeoutMs: DEFAULT_TIMEOUT_MS,
  maxPages: DEFAULT_MAX_PAGES,
  retryAttempts: DEFAULT_RETRY_ATTEMPTS,
  retryBackoffMs: DEFAULT_RETRY_BACKOFF_MS,
  maxRetryBackoffMs: MAX_RETRY_BACKOFF_MS,
  staleDataAgeMs: STALE_DATA_AGE_MS,
  startCursor: null,
  deadlineMs: Number.POSITIVE_INFINITY,
};

/**
 * Result of a paginated query.
 */
export interface PaginatedResult<T> {
  items: T[];
  hasMore: boolean;
  nextCursor: string | null;
  totalFetched: number;
  /** Exhausting the source's current query does not prove lifetime wallet completeness. */
  completion?: "complete" | "page_limit" | "partial_error" | "cursor_loop" | "unknown";
  pagesFetched?: number;
  invalidRows?: number;
  errors?: string[];
  provenance?: Provenance[];
}

export class WalletProviderDeferredError extends Error {
  constructor(
    message: string,
    public readonly retryAtMs: number,
    public readonly status = 429,
  ) {
    super(message);
    this.name = "WalletProviderDeferredError";
  }
}

/** Provider Retry-After can be seconds or an HTTP date. Never shorten its wait. */
export function walletRetryAfterMs(value: string | null, now = Date.now()): number | null {
  if (!value?.trim()) return null;
  if (/^\d+(?:\.\d+)?$/.test(value.trim())) {
    const delay = Number(value) * 1000;
    return Number.isFinite(delay) ? Math.ceil(delay) : null;
  }
  const at = Date.parse(value);
  return Number.isFinite(at) ? Math.max(0, at - now) : null;
}

/**
 * A discovered wallet with metadata.
 */
export interface DiscoveredWallet {
  address: string;
  source: "market" | "user_query" | "activity" | "positions";
  conditionId?: string;
  firstSeenAt: string; // ISO 8601
  lastSeenAt: string; // ISO 8601
  tradeCount: number;
  observedVolume: string | null; // Total volume observed (as string to preserve precision)
  provenance: Provenance;
}

/**
 * Result of wallet discovery from a market.
 */
export interface MarketWalletDiscovery {
  conditionId: string;
  marketUrl: string;
  wallets: DiscoveredWallet[];
  totalTradesFetched: number;
  provenance: Provenance;
}

/**
 * API health status.
 */
export interface ApiHealthStatus {
  status: "healthy" | "degraded" | "unavailable";
  timestamp: string;
  latencyMs: number | null;
  provenance: Provenance;
}

/**
 * HTTP client with retry and timeout support.
 */
class HttpClient {
  private readonly config: Required<Omit<WalletEngineConfig, "signal">> & { signal?: AbortSignal };

  constructor(config: WalletEngineConfig = {}) {
    this.config = { ...DEFAULT_ENGINE_CONFIG, ...config };
    for (const key of ["timeoutMs", "maxPages", "retryAttempts"] as const) {
      if (!Number.isSafeInteger(this.config[key]) || this.config[key] < 1)
        throw new Error(`Invalid wallet engine ${key}`);
    }
    for (const key of ["retryBackoffMs", "maxRetryBackoffMs"] as const) {
      if (!Number.isFinite(this.config[key]) || this.config[key] < 0)
        throw new Error(`Invalid wallet engine ${key}`);
    }
    if (
      this.config.startCursor != null &&
      (typeof this.config.startCursor !== "string" ||
        !this.config.startCursor ||
        this.config.startCursor.length > 8192)
    )
      throw new Error("Invalid wallet engine startCursor");
    if (typeof this.config.deadlineMs !== "number" || Number.isNaN(this.config.deadlineMs))
      throw new Error("Invalid wallet engine deadlineMs");
  }

  async fetchJson(url: string): Promise<{ response: Response; data: unknown }> {
    for (let attempt = 0; attempt < this.config.retryAttempts; attempt++) {
      const remaining = Math.min(this.config.timeoutMs, this.config.deadlineMs - Date.now());
      if (remaining <= 0) throw new Error("Wallet provider deadline exceeded");
      const controller = new AbortController();
      const onAbort = () => controller.abort(this.config.signal?.reason);
      if (this.config.signal?.aborted) onAbort();
      else this.config.signal?.addEventListener("abort", onAbort, { once: true });
      const timer = setTimeout(() => controller.abort(), remaining);
      let retryDelay: number | null = null;
      try {
        const work = (async () => {
          const response = await fetch(url, {
            signal: controller.signal,
            headers: {
              Accept: "application/json",
              "User-Agent": "7x-Intelligence-V2/2B.2",
            },
          });
          if (!response.ok) return { response, data: null };
          return { response, data: await response.json() };
        })();
        const result = await abortableWork(work, controller.signal);
        if (result.response.status === 429 || result.response.status >= 500) {
          const providerDelay = walletRetryAfterMs(result.response.headers.get("Retry-After"));
          retryDelay =
            providerDelay ??
            Math.min(this.config.retryBackoffMs * 2 ** attempt, this.config.maxRetryBackoffMs);
          if (
            attempt + 1 >= this.config.retryAttempts ||
            retryDelay > this.config.maxRetryBackoffMs ||
            Date.now() + retryDelay >= this.config.deadlineMs
          ) {
            throw new WalletProviderDeferredError(
              `HTTP ${result.response.status}; provider retry deferred`,
              Date.now() + retryDelay,
              result.response.status,
            );
          }
        } else return result;
      } catch (error) {
        if (controller.signal.aborted) {
          if (this.config.signal?.aborted)
            throw Object.assign(new Error("Wallet provider request aborted"), {
              name: "AbortError",
            });
          throw new Error(`Request timeout after ${remaining}ms: ${url}`);
        }
        throw error;
      } finally {
        clearTimeout(timer);
        this.config.signal?.removeEventListener("abort", onAbort);
      }
      if (retryDelay != null) await abortableDelay(retryDelay, this.config.signal);
    }
    throw new Error(`Max retry attempts (${this.config.retryAttempts}) exceeded for ${url}`);
  }
}

function abortableWork<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  return new Promise<T>((resolve, reject) => {
    const aborted = () =>
      reject(Object.assign(new Error("Wallet operation aborted"), { name: "AbortError" }));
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
function abortableDelay(delay: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const aborted = () => {
      clearTimeout(timer);
      reject(Object.assign(new Error("Wallet retry aborted"), { name: "AbortError" }));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", aborted);
      resolve();
    }, delay);
    if (signal?.aborted) aborted();
    else signal?.addEventListener("abort", aborted, { once: true });
  });
}

/**
 * Normalizes numeric string values to proper numbers.
 * Returns the original string if parsing fails.
 */
export function normalizeNumericString(value: string): number | string {
  const num = parseFloat(value);
  if (!Number.isFinite(num)) {
    return value;
  }
  return num;
}

/**
 * Creates provenance information for a request.
 */
function createProvenance(sourceId: string, url: string): Provenance {
  return {
    source_id: sourceId,
    source_url: url,
    fetched_at: new Date().toISOString(),
  };
}

/**
 * Deduplicates trades based on transaction_hash + condition_id + outcome_index + token_id + size + price.
 * Inclui condition_id e token_id porque o mesmo transaction_hash pode aparecer em mercados diferentes.
 * Verificado: a API v2 retorna o mesmo tx_hash para negociações em diferentes condition_ids.
 */
function canonicalDecimal(raw: string): string {
  const match = /^([+-]?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(raw);
  if (!match) return raw;
  let digits = `${match[2]}${match[3] ?? ""}`.replace(/^0+/, "");
  if (!digits) return "0";
  let exponent = Number(match[4] ?? 0) - (match[3]?.length ?? 0);
  while (digits.endsWith("0")) {
    digits = digits.slice(0, -1);
    exponent++;
  }
  return `${match[1] === "-" ? "-" : ""}${digits}e${exponent}`;
}

/** Complete fill fingerprint, including wallet/side/time/log; a transaction is not a fill. */
export function walletEngineTradeKey(trade: TradeRecord): string {
  return JSON.stringify([
    trade.transaction_hash.toLowerCase(),
    trade.condition_id.toLowerCase(),
    trade.proxy_wallet.toLowerCase(),
    trade.token_id.toLowerCase(),
    trade.side,
    trade.outcome_index,
    canonicalDecimal(trade.size),
    canonicalDecimal(trade.price),
    Date.parse(trade.timestamp),
    trade.log_index ?? -1,
  ]);
}

/** One common pagination path keeps cursor/completeness semantics equal for all endpoints. */
async function fetchPaginated<T>(
  endpoint: string,
  parameter: "condition" | "user",
  value: string,
  config: WalletEngineConfig,
  decode: (raw: unknown, provenance: Provenance) => T[],
  key?: (item: T) => string,
): Promise<PaginatedResult<T>> {
  const client = new HttpClient(config);
  const cfg = { ...DEFAULT_ENGINE_CONFIG, ...config };
  const items: T[] = [],
    seen = new Set<string>(),
    visited = new Set<string | null>();
  const errors: string[] = [],
    provenance: Provenance[] = [];
  let nextCursor = cfg.startCursor,
    totalFetched = 0,
    invalidRows = 0,
    pagesFetched = 0;
  let completion: NonNullable<PaginatedResult<T>["completion"]> = "unknown";
  let hasMore = true;
  while (pagesFetched < cfg.maxPages) {
    if (visited.has(nextCursor)) {
      completion = "cursor_loop";
      errors.push("Provider cursor repeated; coverage is incomplete.");
      break;
    }
    visited.add(nextCursor);
    const url = `${endpoint}?${parameter}=${encodeURIComponent(value)}&limit=${MAX_LIMIT}${nextCursor ? `&cursor=${encodeURIComponent(nextCursor)}` : ""}`;
    try {
      const { response, data: raw } = await client.fetchJson(url);
      if (!response.ok)
        throw new Error(`HTTP ${response.status} ${response.statusText} for ${url}`);
      if (!raw || typeof raw !== "object" || !Array.isArray((raw as ApiResponse<unknown>).data))
        throw new Error("Invalid paginated data format");
      const body = raw as ApiResponse<unknown>;
      const pagination = body.pagination as
        { next_cursor?: unknown; has_more?: unknown } | undefined;
      if (
        pagination?.next_cursor != null &&
        (typeof pagination.next_cursor !== "string" ||
          !pagination.next_cursor ||
          pagination.next_cursor.length > 8192)
      )
        throw new Error("Invalid provider cursor");
      const next = typeof pagination?.next_cursor === "string" ? pagination.next_cursor : null;
      if (typeof pagination?.has_more !== "undefined" && typeof pagination.has_more !== "boolean")
        throw new Error("Invalid provider has_more");
      if (pagination?.has_more === false && next != null)
        throw new Error("Inconsistent provider pagination");
      const pageProvenance = createProvenance("polymarket-data-api-v2", url);
      const decoded = decode(raw, pageProvenance);
      totalFetched += body.data.length;
      invalidRows += body.data.length - decoded.length;
      for (const item of decoded) {
        if (key) {
          const itemKey = key(item);
          if (seen.has(itemKey)) continue;
          seen.add(itemKey);
        }
        items.push(item);
      }
      provenance.push(pageProvenance);
      pagesFetched++;
      nextCursor = next;
      if (
        !pagination ||
        (!("next_cursor" in pagination) && pagination.has_more !== false) ||
        (pagination.has_more === true && next == null)
      ) {
        completion = "unknown";
        errors.push("Provider did not supply a usable continuation/completion marker.");
        hasMore = true;
        break;
      }
      hasMore = next != null;
      if (!hasMore) {
        completion = "complete";
        break;
      }
      completion = "page_limit";
      if (visited.has(nextCursor)) {
        completion = "cursor_loop";
        errors.push("Provider cursor repeated; coverage is incomplete.");
        break;
      }
    } catch (error) {
      if (pagesFetched === 0) throw error;
      errors.push(error instanceof Error ? error.message : String(error));
      completion = "partial_error";
      hasMore = true;
      break;
    }
  }
  if (invalidRows)
    errors.push(`${invalidRows} provider rows failed validation; coverage is incomplete.`);
  return {
    items,
    hasMore,
    nextCursor,
    totalFetched,
    completion,
    pagesFetched,
    invalidRows,
    errors,
    provenance,
  };
}
function decodeTrades(raw: unknown, provenance: Provenance): EngineTrade[] {
  const receivedAt = new Date().toISOString();
  return parseTradesResponse(raw).map((trade) => ({
    ...trade,
    ...provenance,
    receivedAt,
    observedLatencyMs: calculateLatency(trade.timestamp, receivedAt),
  }));
}

/** Fetch historical pages for a condition. A returned cursor is not a live-stream cursor. */
export async function fetchTradesByCondition(
  conditionId: string,
  config: WalletEngineConfig = {},
): Promise<PaginatedResult<EngineTrade>> {
  if (!validateConditionId(conditionId)) throw new Error(`Invalid condition ID: ${conditionId}`);
  return fetchPaginated(
    TRADES_ENDPOINT,
    "condition",
    conditionId,
    config,
    decodeTrades,
    walletEngineTradeKey,
  );
}
export async function fetchTradesByWallet(
  walletAddress: string,
  config: WalletEngineConfig = {},
): Promise<PaginatedResult<EngineTrade>> {
  if (!validateWalletAddress(walletAddress))
    throw new Error(`Invalid wallet address: ${walletAddress}`);
  return fetchPaginated(
    TRADES_ENDPOINT,
    "user",
    walletAddress,
    config,
    decodeTrades,
    walletEngineTradeKey,
  );
}
/** Raw activity retains its unverified provider schema; provenance is returned per page. */
export async function fetchActivityByWallet(
  walletAddress: string,
  config: WalletEngineConfig = {},
): Promise<PaginatedResult<unknown>> {
  if (!validateWalletAddress(walletAddress))
    throw new Error(`Invalid wallet address: ${walletAddress}`);
  return fetchPaginated(
    ACTIVITY_ENDPOINT,
    "user",
    walletAddress,
    config,
    (raw) => (raw as ApiResponse<unknown>).data,
  );
}
export async function fetchPositionsByWallet(
  walletAddress: string,
  config: WalletEngineConfig = {},
): Promise<PaginatedResult<unknown>> {
  if (!validateWalletAddress(walletAddress))
    throw new Error(`Invalid wallet address: ${walletAddress}`);
  return fetchPaginated(
    POSITIONS_ENDPOINT,
    "user",
    walletAddress,
    config,
    (raw) => (raw as ApiResponse<unknown>).data,
  );
}

/**
 * Checks API health status.
 */
export async function checkApiHealth(config: WalletEngineConfig = {}): Promise<ApiHealthStatus> {
  const client = new HttpClient(config);
  const startTime = Date.now();

  const sourceId = "polymarket-data-api-v2";
  const url = STATUS_ENDPOINT;
  const provenance = createProvenance(sourceId, url);

  try {
    const { response, data: raw } = await client.fetchJson(url);
    const latencyMs = Date.now() - startTime;

    if (!response.ok) {
      return {
        status: "degraded",
        timestamp: new Date().toISOString(),
        latencyMs,
        provenance,
      };
    }

    const data = raw as { status?: unknown; data?: { status?: unknown } } | null;

    // Check if API is healthy based on response
    const isHealthy =
      data?.status === "ok" || data?.status === "healthy" || data?.data?.status === "ok";

    return {
      status: isHealthy ? "healthy" : "degraded",
      timestamp: new Date().toISOString(),
      latencyMs,
      provenance,
    };
  } catch (error) {
    return {
      status: "unavailable",
      timestamp: new Date().toISOString(),
      latencyMs: null,
      provenance,
    };
  }
}

/**
 * Discovers wallets from a specific market's trades.
 * Extracts proxy_wallet, validates addresses, removes duplicates.
 */
export async function discoverWalletsFromMarket(
  conditionId: string,
  config: WalletEngineConfig = {},
): Promise<MarketWalletDiscovery> {
  if (!validateConditionId(conditionId)) {
    throw new Error(`Invalid condition ID: ${conditionId}`);
  }

  const sourceId = "polymarket-data-api-v2";
  const marketUrl = `https://polymarket.com/market/${conditionId}`;
  const provenance = createProvenance(sourceId, marketUrl);

  const result = await fetchTradesByCondition(conditionId, config);

  // Track wallets and their metadata
  const walletMap = new Map<string, DiscoveredWallet>();

  for (const trade of result.items) {
    const address = trade.proxy_wallet;

    // Validate address
    if (!validateStoredWalletAddress(address)) {
      continue;
    }

    const normalizedAddress = address.toLowerCase();

    // Parse numeric values for volume calculation
    const size = parseFloat(trade.size);
    const price = parseFloat(trade.price);
    const volume =
      Number.isFinite(size) && Number.isFinite(price) ? (size * price).toString() : null;

    if (walletMap.has(normalizedAddress)) {
      const existing = walletMap.get(normalizedAddress)!;
      walletMap.set(normalizedAddress, {
        ...existing,
        lastSeenAt: trade.timestamp > existing.lastSeenAt ? trade.timestamp : existing.lastSeenAt,
        tradeCount: existing.tradeCount + 1,
        observedVolume: volume
          ? (parseFloat(existing.observedVolume ?? "0") + parseFloat(volume)).toString()
          : existing.observedVolume,
      });
    } else {
      walletMap.set(normalizedAddress, {
        address: normalizedAddress,
        source: "market",
        conditionId,
        firstSeenAt: trade.timestamp,
        lastSeenAt: trade.timestamp,
        tradeCount: 1,
        observedVolume: volume,
        provenance: {
          ...provenance,
          source_url: `${TRADES_ENDPOINT}?condition=${conditionId}`,
        },
      });
    }
  }

  const wallets = [...walletMap.values()];

  return {
    conditionId,
    marketUrl,
    wallets,
    totalTradesFetched: result.totalFetched,
    provenance,
  };
}

/**
 * Collects all unique wallets from multiple markets.
 */
export async function discoverWalletsFromMarkets(
  conditionIds: string[],
  config: WalletEngineConfig = {},
): Promise<{
  markets: MarketWalletDiscovery[];
  allWallets: DiscoveredWallet[];
  totalTradesFetched: number;
}> {
  const discoveries: MarketWalletDiscovery[] = [];
  const allWalletMap = new Map<string, DiscoveredWallet>();
  let totalTrades = 0;

  for (const conditionId of conditionIds) {
    try {
      const discovery = await discoverWalletsFromMarket(conditionId, config);
      discoveries.push(discovery);
      totalTrades += discovery.totalTradesFetched;

      for (const wallet of discovery.wallets) {
        const key = wallet.address.toLowerCase();
        if (!allWalletMap.has(key)) {
          allWalletMap.set(key, wallet);
        } else {
          // Merge data
          const existing = allWalletMap.get(key)!;
          allWalletMap.set(key, {
            ...existing,
            tradeCount: existing.tradeCount + wallet.tradeCount,
            observedVolume:
              wallet.observedVolume && existing.observedVolume
                ? (
                    parseFloat(wallet.observedVolume) + parseFloat(existing.observedVolume)
                  ).toString()
                : (existing.observedVolume ?? wallet.observedVolume),
            lastSeenAt:
              wallet.lastSeenAt > existing.lastSeenAt ? wallet.lastSeenAt : existing.lastSeenAt,
          });
        }
      }
    } catch (error) {
      // Continue with other markets even if one fails
      console.warn(
        `Failed to discover wallets from market ${conditionId}: ${(error as Error).message}`,
      );
    }
  }

  return {
    markets: discoveries,
    allWallets: [...allWalletMap.values()],
    totalTradesFetched: totalTrades,
  };
}

/**
 * Checkpoint system for recovery after failures.
 * Stores minimal state to resume collection.
 */
export interface EngineCheckpoint {
  lastConditionId?: string;
  lastCursor?: string;
  lastFetchTime: string;
  totalProcessed: number;
}

/**
 * Gets the checkpoint storage directory.
 */
function getCheckpointDir(): string {
  return join(process.cwd(), ".dev", "checkpoints");
}

/**
 * Saves a checkpoint to local storage (for recovery).
 * Uses the same storage directory as wallet-storage.
 */
export async function saveEngineCheckpoint(checkpoint: EngineCheckpoint): Promise<void> {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");

  const dir = getCheckpointDir();
  await fs.mkdir(dir, { recursive: true });

  const checkpointPath = path.join(dir, "wallet-engine-checkpoint.json");
  const tempPath = `${checkpointPath}.tmp.${Date.now()}`;

  await fs.writeFile(tempPath, JSON.stringify(checkpoint, null, 2));
  await fs.rename(tempPath, checkpointPath);
}

/**
 * Loads a checkpoint from local storage.
 */
export async function loadEngineCheckpoint(): Promise<EngineCheckpoint | null> {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");

  const dir = getCheckpointDir();
  const checkpointPath = path.join(dir, "wallet-engine-checkpoint.json");

  try {
    const content = await fs.readFile(checkpointPath, "utf-8");
    return JSON.parse(content) as EngineCheckpoint;
  } catch {
    return null;
  }
}
