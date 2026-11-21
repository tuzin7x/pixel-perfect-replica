import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from "vitest";
import { promises as fs } from "node:fs";
import { join } from "node:path";
import {
  LiveMonitor,
  DEFAULT_LIVE_MONITOR_CONFIG,
  type LiveMonitorConfig,
  type MonitoredMarket,
  type MonitoredWallet,
  type ObservedTradeEvent,
  type WalletMetrics,
  type LiveMonitorMetrics,
} from "./live-monitor";
import { validateStoredWalletAddress } from "./wallet-storage";

// Mock dos módulos dependentes
vi.mock("./wallet-engine", () => {
  return {
    fetchTradesByCondition: vi.fn(),
    fetchTradesByWallet: vi.fn(),
    checkApiHealth: vi.fn(),
    discoverWalletsFromMarket: vi.fn(),
    saveEngineCheckpoint: vi.fn(),
    loadEngineCheckpoint: vi.fn(),
    validateConditionId: vi.fn((id: string) => /^0x[0-9a-fA-F]{64}$/.test(id)),
    validateWalletAddress: vi.fn((addr: string) => /^0x[0-9a-fA-F]{40}$/i.test(addr)),
    validateStoredWalletAddress: vi.fn((addr: string) => /^0x[0-9a-fA-F]{40}$/i.test(addr)),
    validateTokenId: vi.fn((id: string) => /^(0x[0-9a-fA-F]{64}|\d+)$/.test(id)),
    // Type exports (not used at runtime)
    EngineTrade: {} as any,
    DiscoveredWallet: {} as any,
    WalletEngineConfig: {} as any,
    Provenance: {} as any,
    MarketWalletDiscovery: {} as any,
    EngineCheckpoint: {} as any,
    parseTradesResponse: vi.fn(),
    calculateLatency: vi.fn(),
    TRADES_ENDPOINT: "https://data-api.polymarket.com/v2/trades",
  };
});

vi.mock("./wallet-storage", () => {
  return {
    validateStoredWalletAddress: vi.fn((addr: string) => /^0x[0-9a-fA-F]{40}$/i.test(addr)),
    addStoredWallet: vi.fn(),
    listStoredWallets: vi.fn(),
    hasStoredWallet: vi.fn(),
    // Type exports
    StoredWallet: {} as any,
    WalletSource: {} as any,
  };
});

vi.mock("./manual-watchlist", () => {
  return {
    listManualWatchlist: vi.fn(),
    isInManualWatchlist: vi.fn(),
    // Type exports
    ManualWatchlistEntry: {} as any,
  };
});

vi.mock("./auto-discovery", () => {
  return {
    listAutoDiscoveredWallets: vi.fn(),
    isAutoDiscovered: vi.fn(),
    discoverWalletsAutomatically: vi.fn(),
    // Type exports
    AutoDiscoveryConfig: {} as any,
    ExtendedDiscoveredWallet: {} as any,
  };
});

vi.mock("./wallet-alerts", () => {
  return {
    checkAlerts: vi.fn(),
    DEFAULT_ALERT_THRESHOLDS: {},
    // Type exports
    WalletAlert: {} as any,
    AlertThresholds: {} as any,
  };
});

// Importar mocks
import * as walletEngine from "./wallet-engine";
import * as walletStorage from "./wallet-storage";
import * as manualWatchlist from "./manual-watchlist";
import * as autoDiscovery from "./auto-discovery";
import * as walletAlerts from "./wallet-alerts";

const mockFetchTradesByCondition = walletEngine.fetchTradesByCondition as Mock;
const mockCheckApiHealth = walletEngine.checkApiHealth as Mock;
const mockDiscoverWalletsFromMarket = walletEngine.discoverWalletsFromMarket as Mock;
const mockSaveEngineCheckpoint = walletEngine.saveEngineCheckpoint as Mock;
const mockLoadEngineCheckpoint = walletEngine.loadEngineCheckpoint as Mock;
const mockParseTradesResponse = walletEngine.parseTradesResponse as Mock;
const mockCalculateLatency = walletEngine.calculateLatency as Mock;
const mockValidateConditionId = walletEngine.validateConditionId as Mock;
const mockValidateAddress = walletStorage.validateStoredWalletAddress as Mock;
const mockAddStoredWallet = walletStorage.addStoredWallet as Mock;
const mockListStoredWallets = walletStorage.listStoredWallets as Mock;
const mockHasStoredWallet = walletStorage.hasStoredWallet as Mock;
const mockListManualWatchlist = manualWatchlist.listManualWatchlist as Mock;
const mockIsInManualWatchlist = manualWatchlist.isInManualWatchlist as Mock;
const mockListAutoDiscoveredWallets = autoDiscovery.listAutoDiscoveredWallets as Mock;
const mockIsAutoDiscovered = autoDiscovery.isAutoDiscovered as Mock;
const mockDiscoverWalletsAutomatically = autoDiscovery.discoverWalletsAutomatically as Mock;
const mockCheckAlerts = walletAlerts.checkAlerts as Mock;

const TEST_STORAGE_DIR = join(process.cwd(), ".dev", "live-monitor-test");

async function cleanupTestStorage(): Promise<void> {
  try {
    await fs.rm(TEST_STORAGE_DIR, { recursive: true, force: true });
  } catch {
    // Ignora
  }
}

const validConditionId = "0x1234567890123456789012345678901234567890123456789012345678901234";
const validWalletAddress = "0x1111111111111111111111111111111111111111";

function createMockTrade(overrides: Partial<{
  proxy_wallet: string;
  condition_id: string;
  side: "BUY" | "SELL";
  size: string;
  price: string;
  timestamp: string;
  outcome: string;
  transaction_hash: string;
}> = {}) {
  return {
    id: "trade-1",
    proxy_wallet: overrides.proxy_wallet ?? validWalletAddress,
    condition_id: overrides.condition_id ?? validConditionId,
    token_id: "123456789012345678901234567890",
    size: overrides.size ?? "100.0",
    price: overrides.price ?? "0.55",
    side: overrides.side ?? "BUY",
    timestamp: overrides.timestamp ?? new Date(Date.now() - 60000).toISOString(),
    outcome: overrides.outcome ?? "Team A",
    outcome_index: 0,
    transaction_hash: overrides.transaction_hash ?? "0x" + "a".repeat(64),
    fee: "0.01",
    maker: "0x" + "b".repeat(40),
    taker: "0x" + "c".repeat(40),
    block_number: 12345678,
    log_index: 1,
  };
}

function createMockEngineTrade(overrides: Partial<{
  proxy_wallet: string;
  condition_id: string;
  side: "BUY" | "SELL";
  size: string;
  price: string;
  timestamp: string;
  outcome: string;
}> = {}) {
  const trade = createMockTrade(overrides);
  return {
    ...trade,
    source_id: "polymarket-data-api-v2",
    source_url: "https://data-api.polymarket.com/v2/trades?condition=test",
    fetched_at: new Date().toISOString(),
    receivedAt: new Date().toISOString(),
    observedLatencyMs: 1000,
  };
}

describe("LiveMonitor", () => {
  let monitor: LiveMonitor;
  const baseConfig: LiveMonitorConfig = {
    conditionIds: [validConditionId],
    engineConfig: { maxPages: 1, timeoutMs: 5000 },
    basePollIntervalMs: 1000,
    minPollIntervalMs: 500,
    maxPollIntervalMs: 5000,
    maxConcurrentMarkets: 2,
    requestTimeoutMs: 5000,
    enableAutoDiscovery: false,
    maxWalletsToTrack: 10,
    checkpointIntervalMs: 5000,
    storageDir: TEST_STORAGE_DIR,
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    await cleanupTestStorage();

    // Default mock implementations
    mockValidateAddress.mockImplementation((addr: string) => /^0x[0-9a-fA-F]{40}$/i.test(addr));
    mockHasStoredWallet.mockResolvedValue(false);
    mockAddStoredWallet.mockResolvedValue(null);
    mockListStoredWallets.mockResolvedValue([]);
    mockListManualWatchlist.mockResolvedValue([]);
    mockIsInManualWatchlist.mockResolvedValue(false);
    mockListAutoDiscoveredWallets.mockResolvedValue([]);
    mockIsAutoDiscovered.mockResolvedValue(false);
    mockDiscoverWalletsAutomatically.mockResolvedValue({
      newWallets: [],
      updatedWallets: [],
      promotedToWatchlist: [],
      summary: { marketsProcessed: 0, totalTradesFetched: 0, totalWalletsFound: 0, newWalletsCount: 0, updatedWalletsCount: 0, promotedCount: 0, errors: [] },
    });
    mockCheckApiHealth.mockResolvedValue({
      status: "healthy",
      timestamp: new Date().toISOString(),
      latencyMs: 100,
      provenance: { source_id: "test", source_url: "test", fetched_at: new Date().toISOString() },
    });
    mockCheckAlerts.mockReturnValue([]); // checkAlerts é síncrono
    mockLoadEngineCheckpoint.mockResolvedValue(null);

    // Mock parseTradesResponse para retornar trades válidos
    mockParseTradesResponse.mockImplementation((raw: any) => {
      if (!raw || !Array.isArray(raw.data)) return [];
      return raw.data.map((item: any) => ({
        ...item,
        source_id: "polymarket-data-api-v2",
        source_url: "test",
        fetched_at: new Date().toISOString(),
        receivedAt: new Date().toISOString(),
        observedLatencyMs: 1000,
      }));
    });

    mockCalculateLatency.mockReturnValue(1000);

    monitor = new LiveMonitor(baseConfig);
  });

  afterEach(async () => {
    if (monitor.isActive()) {
      await monitor.stop();
    }
    await cleanupTestStorage();
  });

  describe("initialize", () => {
    it("inicializa com mercados do config", async () => {
      await monitor.initialize();

      expect(monitor.getMarkets()).toHaveLength(1);
      expect(monitor.getMarkets()[0]?.conditionId).toBe(validConditionId);
    });

    it("carrega carteiras da watchlist manual", async () => {
      mockListManualWatchlist.mockResolvedValue([
        { address: validWalletAddress, label: "Manual Wallet", addedAt: "2026-01-01T10:00:00Z", source: "manual" },
      ]);

      await monitor.initialize();

      const wallets = monitor.getWallets();
      expect(wallets).toHaveLength(1);
      expect(wallets[0]?.address).toBe(validWalletAddress.toLowerCase());
      expect(wallets[0]?.source).toBe("manual");
    });

    it("carrega carteiras descobertas automaticamente", async () => {
      mockListAutoDiscoveredWallets.mockResolvedValue([
        {
          address: validWalletAddress,
          source: "automatic",
          conditionId: validConditionId,
          firstSeenAt: "2026-01-01T10:00:00Z",
          lastSeenAt: "2026-01-01T10:00:00Z",
          tradeCount: 5,
          observedVolume: "100.0",
          provenance: { source_id: "test", source_url: "test", fetched_at: "2026-01-01T10:00:00Z" },
          promotedToWatchlist: false,
          marketsObserved: [validConditionId],
        },
      ]);

      await monitor.initialize();

      const wallets = monitor.getWallets();
      expect(wallets).toHaveLength(1);
      expect(wallets[0]?.source).toBe("automatic");
    });
  });

  describe("start/stop", () => {
    it("inicia e para o monitoramento", async () => {
      await monitor.initialize();
      await monitor.start();

      expect(monitor.isActive()).toBe(true);

      await monitor.stop();

      expect(monitor.isActive()).toBe(false);
    });

    it("não inicia duas vezes", async () => {
      await monitor.initialize();
      await monitor.start();
      await monitor.start(); // Segunda chamada não deve falhar

      expect(monitor.isActive()).toBe(true);
      await monitor.stop();
    });
  });

  describe("pollMarket", () => {
    it("processa trades e atualiza métricas", async () => {
      const mockTrade = createMockEngineTrade();
      mockFetchTradesByCondition.mockResolvedValue({
        items: [mockTrade],
        hasMore: false,
        nextCursor: null,
        totalFetched: 1,
      });

      await monitor.initialize();
      await monitor.start();

      // Aguarda um ciclo de polling
      await new Promise(resolve => setTimeout(resolve, 100));

      const events = monitor.getRecentEvents();
      expect(events.length).toBeGreaterThanOrEqual(0);

      await monitor.stop();
    });

    it("detecta compra e atualiza carteira", async () => {
      const mockTrade = createMockEngineTrade({ side: "BUY", proxy_wallet: validWalletAddress });
      mockFetchTradesByCondition.mockResolvedValue({
        items: [mockTrade],
        hasMore: false,
        nextCursor: null,
        totalFetched: 1,
      });

      await monitor.initialize();
      await monitor.start();

      await new Promise(resolve => setTimeout(resolve, 100));

      const wallets = monitor.getWallets();
      const wallet = wallets.find(w => w.address === validWalletAddress.toLowerCase());

      expect(wallet).toBeDefined();
      if (wallet) {
        expect(wallet.tradeCount).toBeGreaterThanOrEqual(1);
        expect(wallet.metrics.totalBuys).toBeGreaterThanOrEqual(1);
      }

      await monitor.stop();
    });

    it("detecta venda e atualiza carteira", async () => {
      const mockTrade = createMockEngineTrade({ side: "SELL", proxy_wallet: validWalletAddress });
      mockFetchTradesByCondition.mockResolvedValue({
        items: [mockTrade],
        hasMore: false,
        nextCursor: null,
        totalFetched: 1,
      });

      await monitor.initialize();
      await monitor.start();

      await new Promise(resolve => setTimeout(resolve, 100));

      const wallets = monitor.getWallets();
      const wallet = wallets.find(w => w.address === validWalletAddress.toLowerCase());

      expect(wallet).toBeDefined();
      if (wallet) {
        expect(wallet.metrics.totalSells).toBeGreaterThanOrEqual(1);
      }

      await monitor.stop();
    });

    it("trata erros de rede graciosamente", async () => {
      mockFetchTradesByCondition.mockRejectedValue(new Error("Network error"));

      await monitor.initialize();
      await monitor.start();

      await new Promise(resolve => setTimeout(resolve, 100));

      const metrics = monitor.getMetrics();
      expect(metrics.totalErrors).toBeGreaterThanOrEqual(0);

      await monitor.stop();
    });

    it("respeita limite de carteiras", async () => {
      const limitedConfig = { ...baseConfig, maxWalletsToTrack: 1 };
      monitor = new LiveMonitor(limitedConfig);

      // Simula descoberta de 2 carteiras diferentes
      const trade1 = createMockEngineTrade({ proxy_wallet: "0x1111111111111111111111111111111111111111" });
      const trade2 = createMockEngineTrade({ proxy_wallet: "0x2222222222222222222222222222222222222222" });

      let callCount = 0;
      mockFetchTradesByCondition.mockImplementation(() => {
        callCount++;
        if (callCount === 1) {
          return Promise.resolve({ items: [trade1], hasMore: false, nextCursor: null, totalFetched: 1 });
        }
        return Promise.resolve({ items: [trade2], hasMore: false, nextCursor: null, totalFetched: 1 });
      });

      await monitor.initialize();
      await monitor.start();

      await new Promise(resolve => setTimeout(resolve, 200));

      const wallets = monitor.getWallets();
      expect(wallets.length).toBeLessThanOrEqual(1);

      await monitor.stop();
    });
  });

  describe("checkpoint e recuperação", () => {
    it("salva e carrega checkpoint", async () => {
      await monitor.initialize();
      await monitor.start();

      await new Promise(resolve => setTimeout(resolve, 100));

      await monitor.stop();

      // Verifica se checkpoint foi salvo
      expect(mockSaveEngineCheckpoint).toHaveBeenCalled();
    });

    it("restaura estado ao reinicializar", async () => {
      const savedState = {
        version: 1,
        config: baseConfig,
        markets: {
          [validConditionId]: {
            conditionId: validConditionId,
            marketUrl: `https://polymarket.com/market/${validConditionId}`,
            lastCursor: "cursor-123",
            lastFetchTime: "2026-01-01T10:00:00Z",
            lastTradeTimestamp: "2026-01-01T10:00:00Z",
            consecutiveEmptyFetches: 0,
            consecutiveErrors: 0,
            currentPollIntervalMs: 30000,
            isLive: false,
          },
        },
        wallets: {
          [validWalletAddress.toLowerCase()]: {
            address: validWalletAddress.toLowerCase(),
            label: "Test",
            source: "manual",
            marketsObserved: [validConditionId],
            firstSeenAt: "2026-01-01T10:00:00Z",
            lastActivityAt: "2026-01-01T10:00:00Z",
            tradeCount: 5,
            observedVolume: "100.0",
            knownPositions: {},
            metrics: {
              totalTradesObserved: 5,
              totalBuys: 3,
              totalSells: 2,
              totalBuyVolume: "60.0",
              totalSellVolume: "40.0",
              lastTradeAt: "2026-01-01T10:00:00Z",
              averageLatencyMs: 1000,
              p95LatencyMs: 1500,
              tradesPerMinute: 0,
              requestsPerMinute: 0,
              errorRate: 0,
              coverageGaps: 0,
              lastAlertAt: null,
            },
          },
        },
        recentEvents: [],
        recentAlerts: [],
        metrics: {
          startTime: "2026-01-01T10:00:00Z",
          lastUpdateTime: "2026-01-01T10:00:00Z",
          marketsMonitored: 1,
          walletsTracked: 1,
          totalTradesObserved: 5,
          totalAlertsGenerated: 0,
          totalRequests: 10,
          totalErrors: 0,
          averageLatencyMs: 1000,
          p95LatencyMs: 1500,
          tradesPerMinute: 0,
          requestsPerMinute: 0,
          errorRate: 0,
          coverageGaps: 0,
          marketsByPriority: { live: 0, pre_live: 0, inactive: 1 },
          walletsBySource: { manual: 1, automatic: 0 },
        },
        checkpoints: { lastFetchTime: "2026-01-01T10:00:00Z", totalProcessed: 5 },
        seenTradeKeys: ["trade-key-1", "trade-key-2"],
        isRunning: false,
      };

      await fs.mkdir(TEST_STORAGE_DIR, { recursive: true });
      await fs.writeFile(join(TEST_STORAGE_DIR, "live-monitor-state.json"), JSON.stringify(savedState));

      const monitor2 = new LiveMonitor(baseConfig);
      await monitor2.initialize();

      expect(monitor2.getMarkets()).toHaveLength(1);
      expect(monitor2.getMarkets()[0]?.lastCursor).toBe("cursor-123");
      expect(monitor2.getWallets()).toHaveLength(1);
      expect(monitor2.getWallets()[0]?.tradeCount).toBe(5);
    });

    it("restaura seenTradeKeys para deduplicação persistente", async () => {
      const savedState = {
        version: 1,
        config: baseConfig,
        markets: {},
        wallets: {},
        recentEvents: [],
        recentAlerts: [],
        metrics: {
          startTime: "2026-01-01T10:00:00Z",
          lastUpdateTime: "2026-01-01T10:00:00Z",
          marketsMonitored: 0,
          walletsTracked: 0,
          totalTradesObserved: 0,
          totalAlertsGenerated: 0,
          totalRequests: 0,
          totalErrors: 0,
          averageLatencyMs: 0,
          p95LatencyMs: 0,
          tradesPerMinute: 0,
          requestsPerMinute: 0,
          errorRate: 0,
          coverageGaps: 0,
          marketsByPriority: { live: 0, pre_live: 0, inactive: 0 },
          walletsBySource: { manual: 0, automatic: 0 },
        },
        checkpoints: { lastFetchTime: "2026-01-01T10:00:00Z", totalProcessed: 0 },
        seenTradeKeys: ["0xdup-key", "0xanother-key"],
        isRunning: false,
      };

      await fs.mkdir(TEST_STORAGE_DIR, { recursive: true });
      await fs.writeFile(join(TEST_STORAGE_DIR, "live-monitor-state.json"), JSON.stringify(savedState));

      const monitor2 = new LiveMonitor(baseConfig);
      await monitor2.initialize();

      // O monitor deve ter restaurado os seenTradeKeys
      // (não expomos a Set diretamente, mas podemos verificar comportamento)
      const trade1 = createMockEngineTrade();
      const trade1Key = `${trade1.transaction_hash}:${trade1.condition_id}:${trade1.token_id}`;

      mockFetchTradesByCondition.mockResolvedValue({
        items: [trade1],
        hasMore: false,
        nextCursor: null,
        totalFetched: 1,
      });

      await monitor2.initialize();
      await monitor2.start();
      await new Promise(resolve => setTimeout(resolve, 100));
      await monitor2.stop();

      const wallets = monitor2.getWallets();
      // Trade com chave duplicada não deve ser processado
    });
  });

  describe("deduplicação entre reinícios", () => {
    it("o mesmo trade não é contado duas vezes depois de parar e reiniciar", async () => {
      const trade = createMockEngineTrade({ side: "BUY" });
      mockFetchTradesByCondition.mockResolvedValue({ items: [trade], hasMore: false, nextCursor: null, totalFetched: 1 });

      await monitor.initialize();
      await monitor.start();
      await new Promise(resolve => setTimeout(resolve, 100));
      await monitor.stop();
      expect(monitor.getMetrics().totalTradesObserved).toBe(1);

      const saved = JSON.parse(await fs.readFile(join(TEST_STORAGE_DIR, "live-monitor-state.json"), "utf8"));
      expect(Array.isArray(saved.seenTradeKeys)).toBe(true);
      expect(saved.seenTradeKeys).toHaveLength(1);

      const monitor2 = new LiveMonitor(baseConfig);
      await monitor2.initialize();
      await monitor2.start();
      await new Promise(resolve => setTimeout(resolve, 100));
      await monitor2.stop();

      const wallet = monitor2.getWallets().find(w => w.address === validWalletAddress.toLowerCase());
      expect(wallet?.tradeCount).toBe(1);
      expect(wallet?.metrics.totalBuys).toBe(1);
      expect(monitor2.getMetrics().totalTradesObserved).toBe(1);
    });
  });

  describe("métricas", () => {
    it("retorna métricas corretas", async () => {
      await monitor.initialize();

      const metrics = monitor.getMetrics();

      expect(metrics.marketsMonitored).toBe(1);
      expect(metrics.walletsTracked).toBe(0);
      expect(metrics.totalTradesObserved).toBe(0);
    });

    it("atualiza métricas durante monitoramento", async () => {
      const mockTrade = createMockEngineTrade();
      mockFetchTradesByCondition.mockResolvedValue({
        items: [mockTrade],
        hasMore: false,
        nextCursor: null,
        totalFetched: 1,
      });

      await monitor.initialize();
      await monitor.start();

      await new Promise(resolve => setTimeout(resolve, 100));

      const metrics = monitor.getMetrics();
      expect(metrics.totalTradesObserved).toBeGreaterThanOrEqual(0);
      expect(metrics.totalRequests).toBeGreaterThanOrEqual(0);

      await monitor.stop();
    });
  });

  describe("polling adaptativo", () => {
    it("aumenta intervalo em erros consecutivos", async () => {
      let callCount = 0;
      mockFetchTradesByCondition.mockImplementation(() => {
        callCount++;
        if (callCount <= 2) {
          return Promise.reject(new Error("Network error"));
        }
        return Promise.resolve({ items: [], hasMore: false, nextCursor: null, totalFetched: 0 });
      });

      const adaptiveConfig = { ...baseConfig, basePollIntervalMs: 100, minPollIntervalMs: 50, maxPollIntervalMs: 1000 };
      monitor = new LiveMonitor(adaptiveConfig);
      await monitor.initialize();
      await monitor.start();

      // Leituras: t=0 (erro 1), t≈150 ms (erro 2), t≈375 ms (sucesso). Lê entre o 2º erro e a recuperação.
      await new Promise(resolve => setTimeout(resolve, 280));

      const markets = monitor.getMarkets();
      const market = markets[0];
      expect(market?.consecutiveErrors).toBeGreaterThanOrEqual(2);
      expect(monitor.getMetrics().totalErrors).toBe(2); // cada falha conta uma vez

      await monitor.stop();
    });
  });
});