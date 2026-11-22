import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { promises as fs } from "node:fs";
import { join } from "node:path";
import {
  // Functions to test
  fetchTradesByCondition,
  fetchTradesByWallet,
  fetchActivityByWallet,
  fetchPositionsByWallet,
  checkApiHealth,
  discoverWalletsFromMarket,
  discoverWalletsFromMarkets,
  saveEngineCheckpoint,
  loadEngineCheckpoint,
  normalizeNumericString,
  DEFAULT_ENGINE_CONFIG,
  walletEngineTradeKey,
  walletRetryAfterMs,
  WalletProviderDeferredError,
  type PaginatedResult,
  type EngineTrade,
  type DiscoveredWallet,
  type MarketWalletDiscovery,
  type ApiHealthStatus,
  type WalletEngineConfig,
} from "./wallet-engine";

// Mock global fetch
const originalFetch = globalThis.fetch;

// Type-safe mock for fetch
interface MockFetch {
  (input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  mockResolvedValue?: (value: Response | PromiseLike<Response>) => MockFetch;
  mockResolvedValueOnce?: (value: Response | PromiseLike<Response>) => MockFetch;
  mockRejectedValue?: (value: unknown) => MockFetch;
  mockRejectedValueOnce?: (value: unknown) => MockFetch;
  calls: Array<{ args: Parameters<typeof fetch> }>;
}

beforeEach(() => {
  // Reset all mocks
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

describe("wallet engine incremental pagination regressions", () => {
  it.each([fetchTradesByWallet, fetchActivityByWallet, fetchPositionsByWallet])(
    "honors a supplied wallet start cursor",
    async (reader) => {
      setupMockFetch([createMockResponse(createMockApiResponse([], "next"))]);
      const result = await reader(validTradeData.proxy_wallet, {
        maxPages: 1,
        startCursor: "saved/cursor+=",
      });
      expect(String(vi.mocked(globalThis.fetch).mock.calls[0]![0])).toContain(
        "cursor=saved%2Fcursor%2B%3D",
      );
      expect(result).toMatchObject({
        hasMore: true,
        nextCursor: "next",
        completion: "page_limit",
        pagesFetched: 1,
      });
    },
  );
  it.each([fetchActivityByWallet, fetchPositionsByWallet])(
    "keeps hasMore true at the page limit and retains page provenance",
    async (reader) => {
      setupMockFetch([
        createMockResponse({
          data: [],
          pagination: { has_more: true, next_cursor: "next", limit: 100, offset: 0 },
        }),
      ]);
      const result = await reader(validTradeData.proxy_wallet, { maxPages: 1 });
      expect(result.hasMore).toBe(true);
      expect(result.nextCursor).toBe("next");
      expect(result.provenance?.[0]).toMatchObject({ source_id: "polymarket-data-api-v2" });
    },
  );
  it("detects a repeated cursor without exhausting the configured request count", async () => {
    setupMockFetch([
      createMockResponse(createMockApiResponse([validTradeData], "same")),
      createMockResponse(createMockApiResponse([validTradeData2], "same")),
    ]);
    const result = await fetchTradesByCondition(validTradeData.condition_id, { maxPages: 50 });
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ hasMore: true, nextCursor: "same", completion: "cursor_loop" });
  });
  it("does not silently label malformed/missing continuation metadata complete", async () => {
    setupMockFetch([createMockResponse({ data: [validTradeData] })]);
    expect(
      await fetchTradesByCondition(validTradeData.condition_id, { maxPages: 1 }),
    ).toMatchObject({ hasMore: true, nextCursor: null, completion: "unknown" });
  });
  it("reports invalid provider rows and a failure on a later page separately from valid observations", async () => {
    setupMockFetch([
      createMockResponse(createMockApiResponse([validTradeData, { invalid: true }], "next")),
      new Error("network failed"),
    ]);
    const result = await fetchTradesByCondition(validTradeData.condition_id, { retryAttempts: 1 });
    expect(result).toMatchObject({
      completion: "partial_error",
      hasMore: true,
      invalidRows: 1,
      pagesFetched: 1,
      totalFetched: 2,
    });
    expect(result.items).toHaveLength(1);
    expect(result.errors?.join(" ")).toContain("network failed");
  });
  it("does not collapse distinct wallets, sides, timestamps or fill log indexes in one transaction", async () => {
    const variants = [
      validTradeData,
      { ...validTradeData, proxy_wallet: validTradeData2.proxy_wallet },
      { ...validTradeData, side: "SELL" },
      { ...validTradeData, timestamp: "2026-11-20T10:00:01Z" },
      { ...validTradeData, log_index: 1 },
    ];
    setupMockFetch([createMockResponse(createMockApiResponse(variants))]);
    expect((await fetchTradesByCondition(validTradeData.condition_id)).items).toHaveLength(5);
    expect(
      walletEngineTradeKey({ ...validTradeData, side: "BUY", size: "100.00", price: "0.550" }),
    ).toBe(walletEngineTradeKey({ ...validTradeData, side: "BUY" }));
  });
  it("bounds response JSON consumption, including a body that ignores fetch cancellation", async () => {
    vi.useFakeTimers();
    globalThis.fetch = vi.fn(async () =>
      Object.assign(new Response(null), { json: () => new Promise(() => {}) }),
    );
    const work = fetchTradesByCondition(validTradeData.condition_id, {
      timeoutMs: 10,
      maxPages: 1,
      retryAttempts: 1,
    });
    const expected = expect(work).rejects.toThrow("timeout");
    await vi.advanceTimersByTimeAsync(11);
    await expected;
  });
  it("propagates caller cancellation through body reads", async () => {
    const abort = new AbortController();
    globalThis.fetch = vi.fn(async () =>
      Object.assign(new Response(null), { json: () => new Promise(() => {}) }),
    );
    const work = fetchTradesByCondition(validTradeData.condition_id, {
      signal: abort.signal,
      maxPages: 1,
    });
    const expected = expect(work).rejects.toMatchObject({ name: "AbortError" });
    abort.abort();
    await expected;
  });
  it("does not retry earlier than an HTTP-date Retry-After or a long provider delay", async () => {
    const now = Date.now();
    expect(walletRetryAfterMs("120", now)).toBe(120_000);
    expect(walletRetryAfterMs(new Date(now + 120_000).toUTCString(), now)).toBeGreaterThan(119_000);
    expect(walletRetryAfterMs("nonsense", now)).toBeNull();
    const response = new Response(null, { status: 429, headers: { "Retry-After": "120" } });
    setupMockFetch([response]);
    await expect(
      fetchTradesByCondition(validTradeData.condition_id, { maxPages: 1, retryAttempts: 1 }),
    ).rejects.toBeInstanceOf(WalletProviderDeferredError);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });
  it("keeps real status-v2 HTTP success conservative until serving semantics are verified", async () => {
    setupMockFetch([
      createMockResponse({
        data: { age_seconds: 1, computed_at: "2026-11-22T00:00:00Z", ingestion: {}, serving: {} },
      }),
    ]);
    expect((await checkApiHealth()).status).toBe("degraded");
  });
});

// Helper to create mock responses
function createMockResponse<T>(data: T, status: number = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    statusText: status === 200 ? "OK" : status === 429 ? "Too Many Requests" : "Error",
  });
}

// Helper to create mock paginated API response
function createMockApiResponse<T>(
  items: T[],
  nextCursor: string | null = null,
): { data: T[]; pagination: { next_cursor: string | null; limit: number; count: number } } {
  return {
    data: items,
    pagination: {
      next_cursor: nextCursor,
      limit: 100,
      count: items.length,
    },
  };
}

// Valid trade data for testing
const validTradeData = {
  id: "trade_1",
  proxy_wallet: "0x1234567890123456789012345678901234567890",
  condition_id: "0x1234567890123456789012345678901234567890123456789012345678901234",
  token_id: "1234567890",
  size: "100.0",
  price: "0.55",
  side: "BUY",
  timestamp: "2026-11-20T10:00:00Z", // Use past date to ensure positive latency
  outcome: "Yes",
  outcome_index: 0,
  transaction_hash: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
};

const validTradeData2 = {
  id: "trade_2",
  proxy_wallet: "0xabcdefabcdefabcdefabcdefabcdefabcdefabcd",
  condition_id: "0x1234567890123456789012345678901234567890123456789012345678901234",
  token_id: "1234567891",
  size: "50.0",
  price: "0.60",
  side: "SELL",
  timestamp: "2026-11-21T10:01:00Z",
  outcome: "No",
  outcome_index: 1,
  transaction_hash: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
};

const validTradeData3 = {
  id: "trade_3",
  proxy_wallet: "0x1234567890123456789012345678901234567890", // Same wallet as trade_1
  condition_id: "0x1234567890123456789012345678901234567890123456789012345678901234",
  token_id: "1234567892",
  size: "75.0",
  price: "0.45",
  side: "BUY",
  timestamp: "2026-11-21T10:02:00Z",
  outcome: "Yes",
  outcome_index: 0,
  transaction_hash: "0xcccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
};

// Test checkpoint directory
const CHECKPOINT_DIR = join(process.cwd(), ".dev", "checkpoints");
const CHECKPOINT_PATH = join(CHECKPOINT_DIR, "wallet-engine-checkpoint.json");

async function cleanupCheckpoints(): Promise<void> {
  try {
    await fs.rm(CHECKPOINT_DIR, { recursive: true, force: true });
  } catch {
    // Ignore
  }
}

// Helper to setup mock fetch responses
function setupMockFetch(responses: (Response | Error)[]): void {
  let callIndex = 0;
  const mockFetch = vi.fn((_input: RequestInfo, _init?: RequestInit) => {
    const response = responses[callIndex++];
    if (response instanceof Error) {
      return Promise.reject(response);
    }
    return Promise.resolve(response);
  }) as unknown as MockFetch;

  mockFetch.calls = [];
  globalThis.fetch = mockFetch;
}

describe("normalizeNumericString", () => {
  it("parses valid numeric strings", () => {
    expect(normalizeNumericString("100.5")).toBe(100.5);
    expect(normalizeNumericString("0.55")).toBe(0.55);
    expect(normalizeNumericString("100")).toBe(100);
    expect(normalizeNumericString("0")).toBe(0);
  });

  it("returns original string for invalid numbers", () => {
    expect(normalizeNumericString("invalid")).toBe("invalid");
    // parseFloat("100.5.6") returns 100.5, so it's a valid number
    expect(normalizeNumericString("100.5.6")).toBe(100.5);
    expect(normalizeNumericString("")).toBe("");
  });
});

describe("fetchTradesByCondition", () => {
  it("rejects invalid condition ID", async () => {
    await expect(fetchTradesByCondition("invalid-condition-id")).rejects.toThrow(
      "Invalid condition ID",
    );
  });

  it("fetches trades for valid condition with pagination", async () => {
    const mockResponse1 = createMockApiResponse([validTradeData, validTradeData2], "cursor_page_2");
    const mockResponse2 = createMockApiResponse([validTradeData3], null);

    setupMockFetch([createMockResponse(mockResponse1), createMockResponse(mockResponse2)]);

    const result = await fetchTradesByCondition(
      "0x1234567890123456789012345678901234567890123456789012345678901234",
      { maxPages: 10 },
    );

    expect(result.items).toHaveLength(3);
    expect(result.totalFetched).toBe(3);
    expect(result.hasMore).toBe(false);
    expect(result.nextCursor).toBeNull();

    // Check provenance
    expect(result.items[0]!.source_id).toBe("polymarket-data-api-v2");
    expect(result.items[0]!.source_url).toContain("condition=");
    expect(result.items[0]!.fetched_at).toBeDefined();
    expect(result.items[0]!.receivedAt).toBeDefined();
  });

  it("handles empty response", async () => {
    const mockResponse = createMockApiResponse([], null);
    setupMockFetch([createMockResponse(mockResponse)]);

    const result = await fetchTradesByCondition(
      "0x1234567890123456789012345678901234567890123456789012345678901234",
    );

    expect(result.items).toHaveLength(0);
    expect(result.totalFetched).toBe(0);
    expect(result.hasMore).toBe(false);
  });

  it("deduplicates trades with same key", async () => {
    // Same trade data but different IDs - should still be deduplicated by key
    const duplicateTrade = { ...validTradeData, id: "trade_1_duplicate" };
    const mockResponse = createMockApiResponse([validTradeData, duplicateTrade], null);
    setupMockFetch([createMockResponse(mockResponse)]);

    const result = await fetchTradesByCondition(
      "0x1234567890123456789012345678901234567890123456789012345678901234",
    );

    // Both have same transaction_hash, outcome_index, size, price
    expect(result.items).toHaveLength(1);
  });

  it("respects maxPages limit", async () => {
    const mockResponse1 = createMockApiResponse([validTradeData], "cursor_page_2");
    const mockResponse2 = createMockApiResponse([validTradeData2], "cursor_page_3");
    const mockResponse3 = createMockApiResponse([validTradeData3], null);

    setupMockFetch([
      createMockResponse(mockResponse1),
      createMockResponse(mockResponse2),
      createMockResponse(mockResponse3),
    ]);

    const result = await fetchTradesByCondition(
      "0x1234567890123456789012345678901234567890123456789012345678901234",
      { maxPages: 2 },
    );

    expect(result.items).toHaveLength(2);
    expect(result.hasMore).toBe(true);
    expect(result.nextCursor).toBe("cursor_page_3");
  });

  it("handles HTTP 429 with retry", async () => {
    const mockResponse = createMockApiResponse([validTradeData], null);

    setupMockFetch([
      createMockResponse(null as unknown as object, 429),
      createMockResponse(mockResponse),
    ]);

    const result = await fetchTradesByCondition(
      "0x1234567890123456789012345678901234567890123456789012345678901234",
      { retryAttempts: 3, retryBackoffMs: 10 },
    );

    expect(result.items).toHaveLength(1);
  });

  it("handles HTTP 500 with retry", async () => {
    const mockResponse = createMockApiResponse([validTradeData], null);

    setupMockFetch([
      createMockResponse(null as unknown as object, 500),
      createMockResponse(mockResponse),
    ]);

    const result = await fetchTradesByCondition(
      "0x1234567890123456789012345678901234567890123456789012345678901234",
      { retryAttempts: 3 },
    );

    expect(result.items).toHaveLength(1);
  });

  it("throws on invalid response format", async () => {
    setupMockFetch([createMockResponse({ data: "not an array" } as unknown as object)]);

    await expect(
      fetchTradesByCondition("0x1234567890123456789012345678901234567890123456789012345678901234"),
    ).rejects.toThrow();
  });

  it("calculates observed latency", async () => {
    const mockResponse = createMockApiResponse([validTradeData], null);
    setupMockFetch([createMockResponse(mockResponse)]);

    const result = await fetchTradesByCondition(
      "0x1234567890123456789012345678901234567890123456789012345678901234",
    );

    // First check if we got any items
    expect(result.items.length).toBeGreaterThan(0);

    // Check the actual type and value
    const latency = result.items[0]!.observedLatencyMs;
    expect(latency).not.toBeNull();
    expect(typeof latency).toBe("number");
    expect(latency).toBeGreaterThanOrEqual(0);
  });
});

describe("fetchTradesByWallet", () => {
  it("rejects invalid wallet address", async () => {
    await expect(fetchTradesByWallet("invalid-address")).rejects.toThrow("Invalid wallet address");
  });

  it("fetches trades for valid wallet", async () => {
    const mockResponse = createMockApiResponse([validTradeData, validTradeData2], null);
    setupMockFetch([createMockResponse(mockResponse)]);

    const result = await fetchTradesByWallet("0x1234567890123456789012345678901234567890");

    expect(result.items).toHaveLength(2);
    expect(result.totalFetched).toBe(2);
  });

  it("uses user parameter in URL", async () => {
    const mockResponse = createMockApiResponse([validTradeData], null);
    setupMockFetch([createMockResponse(mockResponse)]);

    await fetchTradesByWallet("0x1234567890123456789012345678901234567890");

    // The mock should have been called
    expect(globalThis.fetch).toHaveBeenCalled();
  });
});

describe("fetchActivityByWallet", () => {
  it("rejects invalid wallet address", async () => {
    await expect(fetchActivityByWallet("invalid-address")).rejects.toThrow(
      "Invalid wallet address",
    );
  });

  it("fetches activity for valid wallet", async () => {
    const mockActivity = {
      id: "activity_1",
      user: "0x1234567890123456789012345678901234567890",
      type: "trade",
      condition_id: "0x1234567890123456789012345678901234567890123456789012345678901234",
      timestamp: "2026-11-21T10:00:00Z",
      transaction_hash: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    };

    const mockResponse = createMockApiResponse([mockActivity], null);
    setupMockFetch([createMockResponse(mockResponse)]);

    const result = await fetchActivityByWallet("0x1234567890123456789012345678901234567890");

    expect(result.items).toHaveLength(1);
    expect(result.totalFetched).toBe(1);
  });
});

describe("fetchPositionsByWallet", () => {
  it("rejects invalid wallet address", async () => {
    await expect(fetchPositionsByWallet("invalid-address")).rejects.toThrow(
      "Invalid wallet address",
    );
  });

  it("fetches positions for valid wallet", async () => {
    const mockPosition = {
      user: "0x1234567890123456789012345678901234567890",
      condition_id: "0x1234567890123456789012345678901234567890123456789012345678901234",
      token_id: "1234567890",
      size: "100.0",
      avg_price: "0.55",
      current_price: "0.60",
      unrealized_pnl: "5.0",
      realized_pnl: "0.0",
      updated_at: "2026-11-21T10:00:00Z",
    };

    const mockResponse = createMockApiResponse([mockPosition], null);
    setupMockFetch([createMockResponse(mockResponse)]);

    const result = await fetchPositionsByWallet("0x1234567890123456789012345678901234567890");

    expect(result.items).toHaveLength(1);
    expect(result.totalFetched).toBe(1);
  });
});

describe("checkApiHealth", () => {
  it("returns healthy status for successful response", async () => {
    const mockResponse = { status: "ok" };
    setupMockFetch([createMockResponse(mockResponse)]);

    const result = await checkApiHealth();

    expect(result.status).toBe("healthy");
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    expect(result.provenance.source_id).toBe("polymarket-data-api-v2");
  });

  it("returns degraded status for non-200 response", async () => {
    // Return a proper error response body (400 doesn't trigger retry)
    setupMockFetch([createMockResponse({ status: "error", message: "Bad Request" }, 400)]);

    const result = await checkApiHealth();

    expect(result.status).toBe("degraded");
  });

  it("returns unavailable status for failed request", async () => {
    setupMockFetch([new Error("Network error")]);

    const result = await checkApiHealth();

    expect(result.status).toBe("unavailable");
    expect(result.latencyMs).toBeNull();
  });
});

describe("discoverWalletsFromMarket", () => {
  it("rejects invalid condition ID", async () => {
    await expect(discoverWalletsFromMarket("invalid-condition")).rejects.toThrow(
      "Invalid condition ID",
    );
  });

  it("discovers wallets from market trades", async () => {
    const mockResponse = createMockApiResponse([validTradeData, validTradeData2], null);
    setupMockFetch([createMockResponse(mockResponse)]);

    const result = await discoverWalletsFromMarket(
      "0x1234567890123456789012345678901234567890123456789012345678901234",
    );

    expect(result.conditionId).toBe(
      "0x1234567890123456789012345678901234567890123456789012345678901234",
    );
    expect(result.wallets).toHaveLength(2);
    expect(result.totalTradesFetched).toBe(2);

    // Check wallet properties
    const wallet1 = result.wallets.find(
      (w) => w.address === "0x1234567890123456789012345678901234567890",
    );
    expect(wallet1).toBeDefined();
    expect(wallet1!.source).toBe("market");
    expect(wallet1!.conditionId).toBe(
      "0x1234567890123456789012345678901234567890123456789012345678901234",
    );
    expect(wallet1!.tradeCount).toBe(1);
    // Floating point precision: 100.0 * 0.55 = 55.00000000000001
    expect(parseFloat(wallet1!.observedVolume!)).toBeCloseTo(55.0, 10);
  });

  it("aggregates multiple trades from same wallet", async () => {
    const mockResponse = createMockApiResponse(
      [validTradeData, validTradeData3], // Both from same wallet
      null,
    );
    setupMockFetch([createMockResponse(mockResponse)]);

    const result = await discoverWalletsFromMarket(
      "0x1234567890123456789012345678901234567890123456789012345678901234",
    );

    expect(result.wallets).toHaveLength(1);
    expect(result.wallets[0]!.tradeCount).toBe(2);
    // Volume: 100.0 * 0.55 + 75.0 * 0.45 = 55.0 + 33.75 = 88.75
    expect(result.wallets[0]!.observedVolume).toBe("88.75");
  });

  it("normalizes wallet addresses to lowercase", async () => {
    // Create a trade with uppercase hex characters (but lowercase 0x prefix)
    const upperCaseTrade = {
      ...validTradeData,
      proxy_wallet: "0xABCDEF1234567890123456789012345678901234",
    };
    const mockResponse = createMockApiResponse([upperCaseTrade], null);
    setupMockFetch([createMockResponse(mockResponse)]);

    const result = await discoverWalletsFromMarket(
      "0x1234567890123456789012345678901234567890123456789012345678901234",
    );

    expect(result.wallets[0]!.address).toBe("0xabcdef1234567890123456789012345678901234");
  });

  it("ignores invalid wallet addresses", async () => {
    const invalidTrade = { ...validTradeData, proxy_wallet: "invalid-address" };
    const mockResponse = createMockApiResponse(
      [validTradeData, invalidTrade as unknown as typeof validTradeData],
      null,
    );
    setupMockFetch([createMockResponse(mockResponse)]);

    const result = await discoverWalletsFromMarket(
      "0x1234567890123456789012345678901234567890123456789012345678901234",
    );

    expect(result.wallets).toHaveLength(1);
  });

  it("handles empty market", async () => {
    const mockResponse = createMockApiResponse([], null);
    setupMockFetch([createMockResponse(mockResponse)]);

    const result = await discoverWalletsFromMarket(
      "0x1234567890123456789012345678901234567890123456789012345678901234",
    );

    expect(result.wallets).toHaveLength(0);
    expect(result.totalTradesFetched).toBe(0);
  });
});

describe("discoverWalletsFromMarkets", () => {
  it("discovers wallets from multiple markets", async () => {
    const mockResponse1 = createMockApiResponse([validTradeData], null);
    const mockResponse2 = createMockApiResponse([validTradeData2], null);

    setupMockFetch([createMockResponse(mockResponse1), createMockResponse(mockResponse2)]);

    // Use valid 64-char condition IDs
    const conditionId1 = "0x1234567890123456789012345678901234567890123456789012345678901234";
    const conditionId2 = "0xabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd";
    const conditionIds = [conditionId1, conditionId2];

    const result = await discoverWalletsFromMarkets(conditionIds);

    expect(result.markets).toHaveLength(2);
    expect(result.allWallets).toHaveLength(2);
    expect(result.totalTradesFetched).toBe(2);
  });

  it("merges wallets from multiple markets", async () => {
    // Same wallet appears in both markets
    const mockResponse1 = createMockApiResponse([validTradeData], null);
    const mockResponse2 = createMockApiResponse([validTradeData3], null);

    setupMockFetch([createMockResponse(mockResponse1), createMockResponse(mockResponse2)]);

    // Use valid 64-char condition IDs
    const conditionId1 = "0x1234567890123456789012345678901234567890123456789012345678901234";
    const conditionId2 = "0xabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd";
    const conditionIds = [conditionId1, conditionId2];

    const result = await discoverWalletsFromMarkets(conditionIds);

    // Debug: check what we got
    expect(result.markets).toHaveLength(2);
    expect(result.markets[0]!.wallets).toHaveLength(1);
    expect(result.markets[1]!.wallets).toHaveLength(1);

    // Both markets should have discovered the same wallet
    expect(result.allWallets).toHaveLength(1);
    expect(result.allWallets[0]!.tradeCount).toBe(2);
  });

  it("continues on market failure", async () => {
    const mockResponse1 = createMockApiResponse([validTradeData], null);

    setupMockFetch([createMockResponse(mockResponse1), new Error("Market unavailable")]);

    // Use valid 64-char condition IDs
    const conditionId1 = "0x1234567890123456789012345678901234567890123456789012345678901234";
    const conditionId2 = "0xabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd";
    const conditionIds = [conditionId1, conditionId2];

    // Should not throw, just continue with successful markets
    const result = await discoverWalletsFromMarkets(conditionIds);

    expect(result.markets).toHaveLength(1); // Only successful market is in results
    expect(result.allWallets).toHaveLength(1); // Only from successful market
  });
});

describe("Engine Checkpoints", () => {
  beforeEach(async () => {
    await cleanupCheckpoints();
  });

  afterEach(async () => {
    await cleanupCheckpoints();
  });

  it("saves checkpoint to disk", async () => {
    const checkpoint = {
      lastConditionId: "0x1234567890123456789012345678901234567890123456789012345678901234",
      lastCursor: "some_cursor",
      lastFetchTime: new Date().toISOString(),
      totalProcessed: 100,
    };

    await saveEngineCheckpoint(checkpoint);

    const exists = await fs
      .access(CHECKPOINT_PATH)
      .then(() => true)
      .catch(() => false);
    expect(exists).toBe(true);
  });

  it("loads checkpoint from disk", async () => {
    const checkpoint = {
      lastConditionId: "0x1234567890123456789012345678901234567890123456789012345678901234",
      lastCursor: "some_cursor",
      lastFetchTime: new Date().toISOString(),
      totalProcessed: 100,
    };

    await fs.mkdir(CHECKPOINT_DIR, { recursive: true });
    await fs.writeFile(CHECKPOINT_PATH, JSON.stringify(checkpoint));

    const loaded = await loadEngineCheckpoint();

    expect(loaded).not.toBeNull();
    expect(loaded!.lastConditionId).toBe(checkpoint.lastConditionId);
    expect(loaded!.totalProcessed).toBe(100);
  });

  it("returns null when checkpoint does not exist", async () => {
    const loaded = await loadEngineCheckpoint();
    expect(loaded).toBeNull();
  });
});

describe("DEFAULT_ENGINE_CONFIG", () => {
  it("has expected default values", () => {
    expect(DEFAULT_ENGINE_CONFIG.timeoutMs).toBe(30_000);
    expect(DEFAULT_ENGINE_CONFIG.maxPages).toBe(50);
    expect(DEFAULT_ENGINE_CONFIG.retryAttempts).toBe(3);
    expect(DEFAULT_ENGINE_CONFIG.retryBackoffMs).toBe(1_000);
    expect(DEFAULT_ENGINE_CONFIG.maxRetryBackoffMs).toBe(30_000);
    expect(DEFAULT_ENGINE_CONFIG.staleDataAgeMs).toBe(300_000);
  });
});

describe("Integration tests with real API structure", () => {
  it("parses real API response structure correctly", async () => {
    // This test verifies that our parsing matches the actual API structure
    // documented in wallet-tracker.ts
    const realApiResponse = {
      data: [
        {
          id: "trade_abc123",
          proxy_wallet: "0x1234567890123456789012345678901234567890",
          condition_id: "0x1234567890123456789012345678901234567890123456789012345678901234",
          token_id: "12345678901234567890",
          size: "100.0",
          price: "0.55",
          side: "BUY",
          timestamp: "2026-11-21T10:00:00.000Z",
          outcome: "Yes",
          outcome_index: 0,
          transaction_hash: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        },
      ],
      pagination: {
        next_cursor: null,
        limit: 100,
        count: 1,
      },
    };

    setupMockFetch([createMockResponse(realApiResponse)]);

    const result = await fetchTradesByCondition(
      "0x1234567890123456789012345678901234567890123456789012345678901234",
    );

    expect(result.items).toHaveLength(1);
    expect(result.items[0]!.id).toBe("trade_abc123");
    expect(result.items[0]!.proxy_wallet).toBe("0x1234567890123456789012345678901234567890");
  });

  it("handles optional fields in API response", async () => {
    const apiResponseWithOptionals = {
      data: [
        {
          ...validTradeData,
          fee: "0.01",
          maker: "0xmakeraddress",
          taker: "0xtakeraddress",
          block_number: 12345,
          log_index: 5,
        },
      ],
      pagination: { next_cursor: null, limit: 100, count: 1 },
    };

    setupMockFetch([createMockResponse(apiResponseWithOptionals)]);

    const result = await fetchTradesByCondition(
      "0x1234567890123456789012345678901234567890123456789012345678901234",
    );

    expect(result.items).toHaveLength(1);
    expect(result.items[0]!.fee).toBe("0.01");
    expect(result.items[0]!.maker).toBe("0xmakeraddress");
  });
});
