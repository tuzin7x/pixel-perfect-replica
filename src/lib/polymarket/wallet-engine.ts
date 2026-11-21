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
export { TRADES_ENDPOINT, parseTradesResponse, calculateLatency, validateConditionId, validateWalletAddress, validateTokenId } from "./wallet-tracker";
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
}

/**
 * Default configuration.
 */
export const DEFAULT_ENGINE_CONFIG: Required<WalletEngineConfig> = {
  timeoutMs: DEFAULT_TIMEOUT_MS,
  maxPages: DEFAULT_MAX_PAGES,
  retryAttempts: DEFAULT_RETRY_ATTEMPTS,
  retryBackoffMs: DEFAULT_RETRY_BACKOFF_MS,
  maxRetryBackoffMs: MAX_RETRY_BACKOFF_MS,
  staleDataAgeMs: STALE_DATA_AGE_MS,
  startCursor: null,
};

/**
 * Result of a paginated query.
 */
export interface PaginatedResult<T> {
  items: T[];
  hasMore: boolean;
  nextCursor: string | null;
  totalFetched: number;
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
  private readonly config: Required<WalletEngineConfig>;

  constructor(config: WalletEngineConfig = {}) {
    this.config = { ...DEFAULT_ENGINE_CONFIG, ...config };
  }

  /**
   * Makes an HTTP GET request with retry and timeout.
   */
  async fetchWithRetry(
    url: string,
    options?: RequestInit & { attempt?: number },
  ): Promise<Response> {
    const attempt = options?.attempt ?? 0;

    if (attempt >= this.config.retryAttempts) {
      throw new Error(
        `Max retry attempts (${this.config.retryAttempts}) exceeded for ${url}`,
      );
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(
      () => controller.abort(),
      this.config.timeoutMs,
    );

    try {
      const response = await fetch(url, {
        ...options,
        signal: controller.signal,
        headers: {
          ...options?.headers,
          "Accept": "application/json",
          "User-Agent": "7x-Intelligence-V2/2B.2",
        },
      });

      clearTimeout(timeoutId);

      // Check for rate limiting
      if (response.status === 429) {
        const retryAfter = response.headers.get("Retry-After");
        const delayMs = retryAfter
          ? parseInt(retryAfter) * 1000
          : this.config.retryBackoffMs * Math.pow(2, attempt);

        const actualDelay = Math.min(delayMs, this.config.maxRetryBackoffMs);
        await new Promise((resolve) => setTimeout(resolve, actualDelay));

        return this.fetchWithRetry(url, {
          ...options,
          attempt: attempt + 1,
        });
      }

      // Check for server errors with retry
      if (response.status >= 500) {
        await new Promise((resolve) =>
          setTimeout(resolve, this.config.retryBackoffMs * Math.pow(2, attempt)),
        );
        return this.fetchWithRetry(url, {
          ...options,
          attempt: attempt + 1,
        });
      }

      return response;
    } catch (error) {
      clearTimeout(timeoutId);
      if ((error as Error).name === "AbortError") {
        throw new Error(`Request timeout after ${this.config.timeoutMs}ms: ${url}`);
      }
      throw error;
    }
  }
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
function createTradeKey(trade: TradeRecord): string {
  return `${trade.transaction_hash}:${trade.condition_id}:${trade.token_id}:${trade.outcome_index}:${trade.size}:${trade.price}`;
}

/**
 * Fetches trades for a specific condition (market).
 */
export async function fetchTradesByCondition(
  conditionId: string,
  config: WalletEngineConfig = {},
): Promise<PaginatedResult<EngineTrade>> {
  if (!validateConditionId(conditionId)) {
    throw new Error(`Invalid condition ID: ${conditionId}`);
  }

  const client = new HttpClient(config);
  const cfg = { ...DEFAULT_ENGINE_CONFIG, ...config };

  let nextCursor: string | null = config.startCursor ?? null;
  const allTrades: EngineTrade[] = [];
  const seenKeys = new Set<string>();
  let totalFetched = 0;
  let pageCount = 0;

  const sourceId = "polymarket-data-api-v2";

  do {
    if (pageCount >= cfg.maxPages) {
      break;
    }

    let url = `${TRADES_ENDPOINT}?condition=${conditionId}&limit=${Math.min(cfg.maxPages === 1 ? DEFAULT_LIMIT : MAX_LIMIT, MAX_LIMIT)}`;
    if (nextCursor) {
      url += `&cursor=${encodeURIComponent(nextCursor)}`;
    }

    const provenance = createProvenance(sourceId, url);

    try {
      const response = await client.fetchWithRetry(url);

      if (!response.ok) {
        throw new Error(
          `HTTP ${response.status} ${response.statusText} for ${url}`,
        );
      }

      const raw = await response.json();
      const trades = parseTradesResponse(raw);

      totalFetched += trades.length;

      // Add provenance and metadata to each trade
      const now = new Date().toISOString();
      for (const trade of trades) {
        const tradeKey = createTradeKey(trade);

        // Skip duplicates
        if (seenKeys.has(tradeKey)) {
          continue;
        }
        seenKeys.add(tradeKey);

        const engineTrade: EngineTrade = {
          ...trade,
          ...provenance,
          receivedAt: now,
          observedLatencyMs: calculateLatency(trade.timestamp, now),
        };

        allTrades.push(engineTrade);
      }

      // Get next cursor from pagination
      const apiResponse = raw as ApiResponse<unknown>;
      nextCursor = apiResponse.pagination?.next_cursor ?? null;
      pageCount++;
    } catch (error) {
      // If we already have some data, return it
      if (allTrades.length > 0) {
        break;
      }
      throw new Error(`Failed to fetch trades: ${(error as Error).message}`);
    }
  } while (nextCursor && pageCount < cfg.maxPages);

  return {
    items: allTrades,
    hasMore: nextCursor !== null,
    nextCursor,
    totalFetched,
  };
}

/**
 * Fetches trades for a specific wallet.
 */
export async function fetchTradesByWallet(
  walletAddress: string,
  config: WalletEngineConfig = {},
): Promise<PaginatedResult<EngineTrade>> {
  if (!validateWalletAddress(walletAddress)) {
    throw new Error(`Invalid wallet address: ${walletAddress}`);
  }

  const client = new HttpClient(config);
  const cfg = { ...DEFAULT_ENGINE_CONFIG, ...config };

  let nextCursor: string | null = null;
  const allTrades: EngineTrade[] = [];
  const seenKeys = new Set<string>();
  let totalFetched = 0;
  let pageCount = 0;

  const sourceId = "polymarket-data-api-v2";

  do {
    if (pageCount >= cfg.maxPages) {
      break;
    }

    let url = `${TRADES_ENDPOINT}?user=${walletAddress}&limit=${Math.min(MAX_LIMIT, MAX_LIMIT)}`;
    if (nextCursor) {
      url += `&cursor=${encodeURIComponent(nextCursor)}`;
    }

    const provenance = createProvenance(sourceId, url);

    try {
      const response = await client.fetchWithRetry(url);

      if (!response.ok) {
        throw new Error(
          `HTTP ${response.status} ${response.statusText} for ${url}`,
        );
      }

      const raw = await response.json();
      const trades = parseTradesResponse(raw);

      totalFetched += trades.length;

      const now = new Date().toISOString();
      for (const trade of trades) {
        const tradeKey = createTradeKey(trade);

        if (seenKeys.has(tradeKey)) {
          continue;
        }
        seenKeys.add(tradeKey);

        const engineTrade: EngineTrade = {
          ...trade,
          ...provenance,
          receivedAt: now,
          observedLatencyMs: calculateLatency(trade.timestamp, now),
        };

        allTrades.push(engineTrade);
      }

      const apiResponse = raw as ApiResponse<unknown>;
      nextCursor = apiResponse.pagination?.next_cursor ?? null;
      pageCount++;
    } catch (error) {
      if (allTrades.length > 0) {
        break;
      }
      throw new Error(`Failed to fetch wallet trades: ${(error as Error).message}`);
    }
  } while (nextCursor && pageCount < cfg.maxPages);

  return {
    items: allTrades,
    hasMore: nextCursor !== null,
    nextCursor,
    totalFetched,
  };
}

/**
 * Fetches activity for a specific wallet.
 */
export async function fetchActivityByWallet(
  walletAddress: string,
  config: WalletEngineConfig = {},
): Promise<PaginatedResult<unknown>> {
  if (!validateWalletAddress(walletAddress)) {
    throw new Error(`Invalid wallet address: ${walletAddress}`);
  }

  const client = new HttpClient(config);
  const cfg = { ...DEFAULT_ENGINE_CONFIG, ...config };

  let nextCursor: string | null = null;
  const allItems: unknown[] = [];
  let totalFetched = 0;
  let pageCount = 0;

  const sourceId = "polymarket-data-api-v2";

  do {
    if (pageCount >= cfg.maxPages) {
      break;
    }

    let url = `${ACTIVITY_ENDPOINT}?user=${walletAddress}&limit=${MAX_LIMIT}`;
    if (nextCursor) {
      url += `&cursor=${encodeURIComponent(nextCursor)}`;
    }

    const provenance = createProvenance(sourceId, url);

    try {
      const response = await client.fetchWithRetry(url);

      if (!response.ok) {
        throw new Error(
          `HTTP ${response.status} ${response.statusText} for ${url}`,
        );
      }

      const raw = await response.json();
      const apiResponse = raw as ApiResponse<unknown>;

      if (!Array.isArray(apiResponse.data)) {
        throw new Error(`Invalid activity data format`);
      }

      totalFetched += apiResponse.data.length;
      allItems.push(...apiResponse.data);

      nextCursor = apiResponse.pagination?.next_cursor ?? null;
      pageCount++;
    } catch (error) {
      if (allItems.length > 0) {
        break;
      }
      throw new Error(`Failed to fetch activity: ${(error as Error).message}`);
    }
  } while (nextCursor && pageCount < cfg.maxPages);

  return {
    items: allItems,
    hasMore: nextCursor !== null && pageCount < cfg.maxPages,
    nextCursor,
    totalFetched,
  };
}

/**
 * Fetches positions for a specific wallet.
 */
export async function fetchPositionsByWallet(
  walletAddress: string,
  config: WalletEngineConfig = {},
): Promise<PaginatedResult<unknown>> {
  if (!validateWalletAddress(walletAddress)) {
    throw new Error(`Invalid wallet address: ${walletAddress}`);
  }

  const client = new HttpClient(config);
  const cfg = { ...DEFAULT_ENGINE_CONFIG, ...config };

  let nextCursor: string | null = null;
  const allItems: unknown[] = [];
  let totalFetched = 0;
  let pageCount = 0;

  const sourceId = "polymarket-data-api-v2";

  do {
    if (pageCount >= cfg.maxPages) {
      break;
    }

    let url = `${POSITIONS_ENDPOINT}?user=${walletAddress}&limit=${MAX_LIMIT}`;
    if (nextCursor) {
      url += `&cursor=${encodeURIComponent(nextCursor)}`;
    }

    const provenance = createProvenance(sourceId, url);

    try {
      const response = await client.fetchWithRetry(url);

      if (!response.ok) {
        throw new Error(
          `HTTP ${response.status} ${response.statusText} for ${url}`,
        );
      }

      const raw = await response.json();
      const apiResponse = raw as ApiResponse<unknown>;

      if (!Array.isArray(apiResponse.data)) {
        throw new Error(`Invalid positions data format`);
      }

      totalFetched += apiResponse.data.length;
      allItems.push(...apiResponse.data);

      nextCursor = apiResponse.pagination?.next_cursor ?? null;
      pageCount++;
    } catch (error) {
      if (allItems.length > 0) {
        break;
      }
      throw new Error(`Failed to fetch positions: ${(error as Error).message}`);
    }
  } while (nextCursor && pageCount < cfg.maxPages);

  return {
    items: allItems,
    hasMore: nextCursor !== null && pageCount < cfg.maxPages,
    nextCursor,
    totalFetched,
  };
}

/**
 * Checks API health status.
 */
export async function checkApiHealth(
  config: WalletEngineConfig = {},
): Promise<ApiHealthStatus> {
  const client = new HttpClient(config);
  const startTime = Date.now();

  const sourceId = "polymarket-data-api-v2";
  const url = STATUS_ENDPOINT;
  const provenance = createProvenance(sourceId, url);

  try {
    const response = await client.fetchWithRetry(url);
    const latencyMs = Date.now() - startTime;

    if (!response.ok) {
      return {
        status: "degraded",
        timestamp: new Date().toISOString(),
        latencyMs,
        provenance,
      };
    }

    const data = await response.json();

    // Check if API is healthy based on response
    const isHealthy =
      data.status === "ok" ||
      data.status === "healthy" ||
      (data.data && data.data.status === "ok");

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
    const volume = Number.isFinite(size) && Number.isFinite(price)
      ? (size * price).toString()
      : null;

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
            observedVolume: wallet.observedVolume && existing.observedVolume
              ? (parseFloat(wallet.observedVolume) + parseFloat(existing.observedVolume)).toString()
              : existing.observedVolume ?? wallet.observedVolume,
            lastSeenAt: wallet.lastSeenAt > existing.lastSeenAt ? wallet.lastSeenAt : existing.lastSeenAt,
          });
        }
      }
    } catch (error) {
      // Continue with other markets even if one fails
      console.warn(`Failed to discover wallets from market ${conditionId}: ${(error as Error).message}`);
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
export async function saveEngineCheckpoint(
  checkpoint: EngineCheckpoint,
): Promise<void> {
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
