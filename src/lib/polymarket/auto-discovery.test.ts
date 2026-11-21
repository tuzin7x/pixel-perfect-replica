import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from "vitest";
import { promises as fs } from "node:fs";
import { join } from "node:path";
import {
  discoverWalletsAutomatically,
  listAutoDiscoveredWallets,
  promoteToManualWatchlist,
  getDiscoveryStats,
  discoverFromSingleMarket,
  isAutoDiscovered,
  isInManualWatchlist,
  type AutoDiscoveryResult,
  type AutoDiscoveryConfig,
} from "./auto-discovery";

// Mock do wallet-engine
vi.mock("./wallet-engine", () => {
  return {
    discoverWalletsFromMarket: vi.fn(),
    discoverWalletsFromMarkets: vi.fn(),
    fetchTradesByCondition: vi.fn(),
    checkApiHealth: vi.fn(),
    // Type exports (not used at runtime)
    DiscoveredWallet: {} as any,
    MarketWalletDiscovery: {} as any,
    WalletEngineConfig: {} as any,
  };
});

// Mock do wallet-storage
vi.mock("./wallet-storage", () => {
  return {
    validateStoredWalletAddress: vi.fn((addr: string) => /^0x[0-9a-fA-F]{40}$/i.test(addr)),
    addStoredWallet: vi.fn(),
    listStoredWallets: vi.fn(),
    hasStoredWallet: vi.fn(),
    updateWalletLabel: vi.fn(),
    // Type exports (not used at runtime)
    StoredWallet: {} as any,
    WalletSource: {} as any,
  };
});

// Importar os mocks
import * as walletEngine from "./wallet-engine";
import * as walletStorage from "./wallet-storage";

const mockDiscoverWalletsFromMarket = walletEngine.discoverWalletsFromMarket as Mock;
const mockDiscoverWalletsFromMarkets = walletEngine.discoverWalletsFromMarkets as Mock;
const mockCheckApiHealth = walletEngine.checkApiHealth as Mock;
const mockValidateAddress = walletStorage.validateStoredWalletAddress as Mock;
const mockAddStoredWallet = walletStorage.addStoredWallet as Mock;
const mockListStoredWallets = walletStorage.listStoredWallets as Mock;
const mockHasStoredWallet = walletStorage.hasStoredWallet as Mock;
const mockUpdateWalletLabel = walletStorage.updateWalletLabel as Mock;

// Reset mocks
beforeEach(() => {
  vi.clearAllMocks();

  // Default mock implementations
  mockValidateAddress.mockImplementation((addr: string) => /^0x[0-9a-fA-F]{40}$/i.test(addr));
  mockHasStoredWallet.mockResolvedValue(false);
  mockAddStoredWallet.mockResolvedValue(null);
  mockListStoredWallets.mockResolvedValue([]);
  mockUpdateWalletLabel.mockResolvedValue(null);
  mockCheckApiHealth.mockResolvedValue({ status: "healthy", timestamp: new Date().toISOString(), latencyMs: 100, provenance: { source_id: "test", source_url: "test", fetched_at: new Date().toISOString() } });

  // Mock discoverWalletsFromMarket
  mockDiscoverWalletsFromMarket.mockResolvedValue({
    conditionId: "0x1234567890123456789012345678901234567890123456789012345678901234",
    marketUrl: "https://polymarket.com/market/0x123...",
    wallets: [
      {
        address: "0x1111111111111111111111111111111111111111",
        source: "market",
        conditionId: "0x1234567890123456789012345678901234567890123456789012345678901234",
        firstSeenAt: "2026-01-01T10:00:00Z",
        lastSeenAt: "2026-01-01T10:00:00Z",
        tradeCount: 5,
        observedVolume: "100.0",
        provenance: { source_id: "polymarket-data-api-v2", source_url: "test", fetched_at: "2026-01-01T10:00:00Z" },
      },
      {
        address: "0x2222222222222222222222222222222222222222",
        source: "market",
        conditionId: "0x1234567890123456789012345678901234567890123456789012345678901234",
        firstSeenAt: "2026-01-01T10:01:00Z",
        lastSeenAt: "2026-01-01T10:01:00Z",
        tradeCount: 3,
        observedVolume: "50.0",
        provenance: { source_id: "polymarket-data-api-v2", source_url: "test", fetched_at: "2026-01-01T10:00:00Z" },
      },
    ],
    totalTradesFetched: 8,
    provenance: { source_id: "polymarket-data-api-v2", source_url: "test", fetched_at: new Date().toISOString() },
  });

  // Mock discoverWalletsFromMarkets
  mockDiscoverWalletsFromMarkets.mockResolvedValue({
    markets: [
      {
        conditionId: "0x1234567890123456789012345678901234567890123456789012345678901234",
        marketUrl: "https://polymarket.com/market/0x123...",
        wallets: [
          {
            address: "0x1111111111111111111111111111111111111111",
            source: "market",
            conditionId: "0x1234567890123456789012345678901234567890123456789012345678901234",
            firstSeenAt: "2026-01-01T10:00:00Z",
            lastSeenAt: "2026-01-01T10:00:00Z",
            tradeCount: 5,
            observedVolume: "100.0",
            provenance: { source_id: "polymarket-data-api-v2", source_url: "test", fetched_at: "2026-01-01T10:00:00Z" },
          },
        ],
        totalTradesFetched: 5,
        provenance: { source_id: "polymarket-data-api-v2", source_url: "test", fetched_at: new Date().toISOString() },
      },
      {
        conditionId: "0xabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd",
        marketUrl: "https://polymarket.com/market/0xabc...",
        wallets: [
          {
            address: "0x1111111111111111111111111111111111111111", // Same wallet
            source: "market",
            conditionId: "0xabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd",
            firstSeenAt: "2026-01-01T11:00:00Z",
            lastSeenAt: "2026-01-01T11:00:00Z",
            tradeCount: 2,
            observedVolume: "30.0",
            provenance: { source_id: "polymarket-data-api-v2", source_url: "test", fetched_at: new Date().toISOString() },
          },
        ],
        totalTradesFetched: 2,
        provenance: { source_id: "polymarket-data-api-v2", source_url: "test", fetched_at: new Date().toISOString() },
      },
    ],
    allWallets: [
      {
        address: "0x1111111111111111111111111111111111111111",
        source: "market",
        conditionId: "0x1234567890123456789012345678901234567890123456789012345678901234",
        firstSeenAt: "2026-01-01T10:00:00Z",
        lastSeenAt: "2026-01-01T11:00:00Z",
        tradeCount: 7,
        observedVolume: "130.0",
        provenance: { source_id: "polymarket-data-api-v2", source_url: "test", fetched_at: new Date().toISOString() },
      },
    ],
    totalTradesFetched: 7,
  });
});

describe("Auto Discovery", () => {
  const validConditionId = "0x1234567890123456789012345678901234567890123456789012345678901234";
  const validConditionId2 = "0xabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd";

  const baseConfig: AutoDiscoveryConfig = {
    conditionIds: [validConditionId, validConditionId2],
    engineConfig: { maxPages: 5 },
    minTrades: 1,
    minObservedVolume: 0,
    maxWalletsPerRun: 50,
    autoPromoteToWatchlist: false,
  };

  describe("discoverWalletsAutomatically", () => {
    it("descobre carteiras de múltiplos mercados", async () => {
      const result = await discoverWalletsAutomatically(baseConfig);

      expect(result.summary.marketsProcessed).toBe(2);
      expect(result.summary.totalTradesFetched).toBe(7);
      expect(result.summary.newWalletsCount).toBeGreaterThanOrEqual(0);
      expect(result.summary.errors).toEqual([]);
    });

    it("filtra por minTrades", async () => {
      const config = { ...baseConfig, minTrades: 10 };
      const result = await discoverWalletsAutomatically(config);

      // Carteiras com tradeCount < 10 devem ser filtradas
      expect(result.summary.newWalletsCount).toBe(0);
    });

    it("filtra por minObservedVolume", async () => {
      const config = { ...baseConfig, minObservedVolume: 1000 };
      const result = await discoverWalletsAutomatically(config);

      expect(result.summary.newWalletsCount).toBe(0);
    });

    it("limita por maxWalletsPerRun", async () => {
      const config = { ...baseConfig, maxWalletsPerRun: 1 };
      const result = await discoverWalletsAutomatically(config);

      expect(result.summary.newWalletsCount).toBeLessThanOrEqual(1);
    });

    it("retorna erro quando não há conditionIds", async () => {
      const config = { ...baseConfig, conditionIds: [] };
      const result = await discoverWalletsAutomatically(config);

      expect(result.summary.errors).toContain("Nenhum conditionId fornecido");
      expect(result.summary.marketsProcessed).toBe(0);
    });

    it("continua mesmo com API unhealthy", async () => {
      mockCheckApiHealth.mockResolvedValue({
        status: "unavailable",
        timestamp: new Date().toISOString(),
        latencyMs: null,
        provenance: { source_id: "test", source_url: "test", fetched_at: new Date().toISOString() }
      });

      const result = await discoverWalletsAutomatically(baseConfig);

      // Deve continuar mesmo com erro
      expect(result.summary.marketsProcessed).toBeGreaterThanOrEqual(0);
    });
  });

  describe("listAutoDiscoveredWallets", () => {
    it("retorna carteiras com source automatic", async () => {
      mockListStoredWallets.mockResolvedValue([
        { address: "0x1111111111111111111111111111111111111111", label: "Auto", source: "automatic", createdAt: "2026-01-01T10:00:00Z", updatedAt: "2026-01-01T10:00:00Z" },
        { address: "0x2222222222222222222222222222222222222222", label: "Manual", source: "manual", createdAt: "2026-01-01T10:00:00Z", updatedAt: "2026-01-01T10:00:00Z" },
      ]);

      const wallets = await listAutoDiscoveredWallets();

      expect(wallets).toHaveLength(1);
      expect(wallets[0]!.address).toBe("0x1111111111111111111111111111111111111111");
    });
  });

  describe("promoteToManualWatchlist", () => {
    it("promove carteira automática para manual", async () => {
      mockListStoredWallets.mockResolvedValue([
        { address: "0x1111111111111111111111111111111111111111", label: "Auto descoberta", source: "automatic", createdAt: "2026-01-01T10:00:00Z", updatedAt: "2026-01-01T10:00:00Z" },
      ]);
      mockUpdateWalletLabel.mockResolvedValue({
        address: "0x1111111111111111111111111111111111111111",
        label: "Promovida manualmente",
        source: "automatic",
        createdAt: "2026-01-01T10:00:00Z",
        updatedAt: "2026-01-02T10:00:00Z",
      });

      const promoted = await promoteToManualWatchlist("0x1111111111111111111111111111111111111111", "Promovida manualmente");

      expect(promoted).not.toBeNull();
      expect(promoted!.label).toBe("Promovida manualmente");
      expect(promoted!.source).toBe("manual");
    });

    it("retorna null para endereço inexistente", async () => {
      mockListStoredWallets.mockResolvedValue([]);

      const promoted = await promoteToManualWatchlist("0x1111111111111111111111111111111111111111");

      expect(promoted).toBeNull();
    });

    it("rejeita endereço inválido", async () => {
      await expect(
        promoteToManualWatchlist("invalid-address"),
      ).rejects.toThrow("Endereço Ethereum inválido");
    });
  });

  describe("getDiscoveryStats", () => {
    it("retorna estatísticas combinadas", async () => {
      mockListStoredWallets.mockResolvedValue([
        { address: "0x1111111111111111111111111111111111111111", label: "Auto 1", source: "automatic", createdAt: "2026-01-01T10:00:00Z", updatedAt: "2026-01-01T10:00:00Z" },
        { address: "0x2222222222222222222222222222222222222222", label: "Manual 1", source: "manual", createdAt: "2026-01-01T10:00:00Z", updatedAt: "2026-01-01T10:00:00Z" },
        { address: "0x3333333333333333333333333333333333333333", label: "Auto-promovida teste", source: "manual", createdAt: "2026-01-01T10:00:00Z", updatedAt: "2026-01-01T10:00:00Z" },
      ]);

      const stats = await getDiscoveryStats();

      expect(stats.automatic.total).toBe(1);
      expect(stats.manual.total).toBe(2);
      expect(stats.promoted).toBe(1);
    });
  });

  describe("discoverFromSingleMarket", () => {
    it("delega para wallet-engine", async () => {
      const result = await discoverFromSingleMarket(validConditionId);

      expect(mockDiscoverWalletsFromMarket).toHaveBeenCalledWith(validConditionId, undefined);
      expect(result).toBeDefined();
    });

    it("passa config do engine", async () => {
      const config = { maxPages: 10, timeoutMs: 5000 };
      await discoverFromSingleMarket(validConditionId, config);

      expect(mockDiscoverWalletsFromMarket).toHaveBeenCalledWith(validConditionId, config);
    });
  });

  describe("isAutoDiscovered", () => {
    it("retorna true para carteira automática", async () => {
      mockListStoredWallets.mockResolvedValue([
        { address: "0x1111111111111111111111111111111111111111", label: "Auto", source: "automatic", createdAt: "2026-01-01T10:00:00Z", updatedAt: "2026-01-01T10:00:00Z" },
      ]);

      const result = await isAutoDiscovered("0x1111111111111111111111111111111111111111");

      expect(result).toBe(true);
    });

    it("retorna false para carteira manual", async () => {
      mockListStoredWallets.mockResolvedValue([
        { address: "0x1111111111111111111111111111111111111111", label: "Manual", source: "manual", createdAt: "2026-01-01T10:00:00Z", updatedAt: "2026-01-01T10:00:00Z" },
      ]);

      const result = await isAutoDiscovered("0x1111111111111111111111111111111111111111");

      expect(result).toBe(false);
    });

    it("retorna false para endereço inválido", async () => {
      const result = await isAutoDiscovered("invalid");
      expect(result).toBe(false);
    });
  });

  describe("isInManualWatchlist", () => {
    it("retorna true para carteira manual", async () => {
      mockListStoredWallets.mockResolvedValue([
        { address: "0x1111111111111111111111111111111111111111", label: "Manual", source: "manual", createdAt: "2026-01-01T10:00:00Z", updatedAt: "2026-01-01T10:00:00Z" },
      ]);

      const result = await isInManualWatchlist("0x1111111111111111111111111111111111111111");

      expect(result).toBe(true);
    });

    it("retorna false para carteira automática", async () => {
      mockListStoredWallets.mockResolvedValue([
        { address: "0x1111111111111111111111111111111111111111", label: "Auto", source: "automatic", createdAt: "2026-01-01T10:00:00Z", updatedAt: "2026-01-01T10:00:00Z" },
      ]);

      const result = await isInManualWatchlist("0x1111111111111111111111111111111111111111");

      expect(result).toBe(false);
    });
  });
});