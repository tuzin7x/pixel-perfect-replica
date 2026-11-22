import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  checkAlerts,
  DEFAULT_ALERT_THRESHOLDS,
  type WalletAlert,
  type AlertThresholds,
  type AlertType,
  type AlertConfidence,
  getRecentAlerts,
  getAlertsByType,
  getAlertsByWallet,
  getAlertStats,
} from "./wallet-alerts";
import { type ObservedTradeEvent, type MonitoredWallet, type MonitoredMarket } from "./live-monitor";
import { type EngineTrade } from "./wallet-engine";
import { type WalletSource } from "./wallet-storage";

const validConditionId = "0x1234567890123456789012345678901234567890123456789012345678901234";
const validWalletAddress = "0x1111111111111111111111111111111111111111";

function createMockEngineTrade(overrides: Partial<{
  proxy_wallet: string;
  condition_id: string;
  side: "BUY" | "SELL";
  size: string;
  price: string;
  timestamp: string;
  outcome: string;
  transaction_hash: string;
  receivedAt: string;
  observedLatencyMs: number | null;
}> = {}): EngineTrade {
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
    source_id: "polymarket-data-api-v2",
    source_url: "https://data-api.polymarket.com/v2/trades?condition=test",
    fetched_at: new Date().toISOString(),
    receivedAt: overrides.receivedAt ?? new Date().toISOString(),
    observedLatencyMs: overrides.observedLatencyMs ?? 1000,
  };
}

function createMockMonitoredWallet(overrides: Partial<{
  address: string;
  source: WalletSource;
  label: string;
  marketsObserved: string[];
  tradeCount: number;
  observedVolume: string;
  metrics: any;
}> = {}): MonitoredWallet {
  return {
    address: overrides.address ?? validWalletAddress.toLowerCase(),
    label: overrides.label ?? "Test Wallet",
    source: overrides.source ?? "manual",
    marketsObserved: overrides.marketsObserved ?? [validConditionId],
    firstSeenAt: "2026-01-01T10:00:00Z",
    lastActivityAt: new Date().toISOString(),
    tradeCount: overrides.tradeCount ?? 5,
    observedVolume: overrides.observedVolume ?? "100.0",
    knownPositions: new Map(),
    metrics: overrides.metrics ?? {
      totalTradesObserved: 5,
      totalBuys: 3,
      totalSells: 2,
      totalBuyVolume: "60.0",
      totalSellVolume: "40.0",
      lastTradeAt: new Date().toISOString(),
      averageLatencyMs: 1000,
      p95LatencyMs: 1500,
      tradesPerMinute: 0,
      requestsPerMinute: 0,
      errorRate: 0,
      coverageGaps: 0,
      lastAlertAt: null,
    },
  };
}

function createMockMonitoredMarket(overrides: Partial<{
  conditionId: string;
  lastCursor: string | null;
  consecutiveEmptyFetches: number;
}> = {}): MonitoredMarket {
  return {
    conditionId: overrides.conditionId ?? validConditionId,
    marketUrl: `https://polymarket.com/market/${overrides.conditionId ?? validConditionId}`,
    lastCursor: overrides.lastCursor ?? null,
    lastFetchTime: new Date().toISOString(),
    lastTradeTimestamp: new Date().toISOString(),
    consecutiveEmptyFetches: overrides.consecutiveEmptyFetches ?? 0,
    consecutiveErrors: 0,
    currentPollIntervalMs: 30000,
    isLive: true,
  };
}

function createMockObservedTradeEvent(overrides: Partial<{
  trade: EngineTrade;
  wallet: MonitoredWallet;
  market: MonitoredMarket;
  tradeType: "BUY" | "SELL";
  sequenceInfo: any;
  positionChange: any;
  coverageGap: boolean;
}> = {}): ObservedTradeEvent {
  const trade = overrides.trade ?? createMockEngineTrade();
  const wallet = overrides.wallet ?? createMockMonitoredWallet();
  const market = overrides.market ?? createMockMonitoredMarket();

  return {
    id: "evt-1",
    trade,
    wallet,
    market,
    detectedAt: new Date().toISOString(),
    tradeType: overrides.tradeType ?? trade.side,
    sequenceInfo: overrides.sequenceInfo,
    positionChange: overrides.positionChange,
    coverageGap: overrides.coverageGap ?? false,
  };
}

describe("WalletAlerts", () => {
  const baseThresholds: AlertThresholds = {
    ...DEFAULT_ALERT_THRESHOLDS,
    largeTradeUsd: 1000, // Lower threshold for testing
    unusualVolumeMultiplier: 2.0,
    repeatedTradesMinCount: 2,
    repeatedTradesTimeWindowMs: 60000,
    positionIncreaseMinPercent: 25,
    positionReductionMinPercent: 25,
  };

  describe("checkAlerts - LARGE_BUY", () => {
    it("gera alerta LARGE_BUY para compra acima do threshold", () => {
      // Trade de 2000 USD (200 * 10 = 2000) - acima de 1000
      const trade = createMockEngineTrade({ size: "200.0", price: "10.0", side: "BUY" });
      const event = createMockObservedTradeEvent({ trade, tradeType: "BUY" });

      const alerts = checkAlerts(event, baseThresholds);

      const largeBuy = alerts.find(a => a.type === "LARGE_BUY");
      expect(largeBuy).toBeDefined();
      expect(largeBuy?.type).toBe("LARGE_BUY");
      expect(largeBuy?.confidence).toBe("confirmed");
      expect(largeBuy?.value.amount).toBe("2000.00");
    });

    it("não gera LARGE_BUY para compra abaixo do threshold", () => {
      const trade = createMockEngineTrade({ size: "10.0", price: "10.0", side: "BUY" }); // 100 USD
      const event = createMockObservedTradeEvent({ trade, tradeType: "BUY" });

      const alerts = checkAlerts(event, baseThresholds);

      const largeBuy = alerts.find(a => a.type === "LARGE_BUY");
      expect(largeBuy).toBeUndefined();
    });

    it("não gera LARGE_BUY para venda", () => {
      const trade = createMockEngineTrade({ size: "200.0", price: "10.0", side: "SELL" });
      const event = createMockObservedTradeEvent({ trade, tradeType: "SELL" });

      const alerts = checkAlerts(event, baseThresholds);

      const largeBuy = alerts.find(a => a.type === "LARGE_BUY");
      expect(largeBuy).toBeUndefined();
    });
  });

  describe("checkAlerts - LARGE_SELL", () => {
    it("gera alerta LARGE_SELL para venda acima do threshold", () => {
      const trade = createMockEngineTrade({ size: "200.0", price: "10.0", side: "SELL" });
      const event = createMockObservedTradeEvent({ trade, tradeType: "SELL" });

      const alerts = checkAlerts(event, baseThresholds);

      const largeSell = alerts.find(a => a.type === "LARGE_SELL");
      expect(largeSell).toBeDefined();
      expect(largeSell?.type).toBe("LARGE_SELL");
      expect(largeSell?.confidence).toBe("confirmed");
    });
  });

  describe("checkAlerts - UNUSUAL_VOLUME", () => {
    it("gera alerta UNUSUAL_VOLUME quando trade excede volume usual", () => {
      const wallet = createMockMonitoredWallet({
        metrics: {
          totalTradesObserved: 10,
          totalBuys: 5,
          totalSells: 5,
          totalBuyVolume: "100.0",
          totalSellVolume: "100.0",
          lastTradeAt: new Date().toISOString(),
          averageLatencyMs: 1000,
          p95LatencyMs: 1500,
          tradesPerMinute: 0,
          requestsPerMinute: 0,
          errorRate: 0,
          coverageGaps: 0,
          lastAlertAt: null,
        },
      });

      // Trade de 1000 USD - 5x o volume usual de 200
      const trade = createMockEngineTrade({ size: "100.0", price: "10.0" }); // 1000 USD
      const event = createMockObservedTradeEvent({ trade, wallet });

      const recentEvents = Array.from({ length: 5 }, (_, i) =>
        createMockObservedTradeEvent({
          trade: createMockEngineTrade({ size: "20.0", price: "10.0" }), // 200 USD cada
        })
      );

      const alerts = checkAlerts(event, baseThresholds, new Map([[wallet.address, wallet]]), recentEvents);

      const unusualVolume = alerts.find(a => a.type === "UNUSUAL_VOLUME");
      expect(unusualVolume).toBeDefined();
      expect(unusualVolume?.confidence).toBe("inferred");
      expect(unusualVolume?.metadata?.multiplier).toBeGreaterThan(2.0);
    });

    it("não gera UNUSUAL_VOLUME sem histórico", () => {
      const wallet = createMockMonitoredWallet({
        tradeCount: 0,
        metrics: {
          totalTradesObserved: 0,
          totalBuys: 0,
          totalSells: 0,
          totalBuyVolume: "0",
          totalSellVolume: "0",
          lastTradeAt: null,
          averageLatencyMs: null,
          p95LatencyMs: null,
          tradesPerMinute: 0,
          requestsPerMinute: 0,
          errorRate: 0,
          coverageGaps: 0,
          lastAlertAt: null,
        },
      });

      const trade = createMockEngineTrade({ size: "100.0", price: "10.0" });
      const event = createMockObservedTradeEvent({ trade, wallet });

      const alerts = checkAlerts(event, baseThresholds, new Map([[wallet.address, wallet]]), []);

      const unusualVolume = alerts.find(a => a.type === "UNUSUAL_VOLUME");
      expect(unusualVolume).toBeUndefined();
    });
  });

  describe("checkAlerts - REPEATED_BUYING", () => {
    it("gera alerta REPEATED_BUYING para compras consecutivas", () => {
      const trade = createMockEngineTrade({ side: "BUY" });
      const event = createMockObservedTradeEvent({
        trade,
        sequenceInfo: {
          sequenceType: "repeated_buy",
          consecutiveCount: 3,
          timeWindowMs: 30000,
          sameOutcome: true,
        },
      });

      const alerts = checkAlerts(event, baseThresholds);

      const repeatedBuying = alerts.find(a => a.type === "REPEATED_BUYING");
      expect(repeatedBuying).toBeDefined();
      expect(repeatedBuying?.confidence).toBe("inferred");
      expect(repeatedBuying?.metadata?.consecutiveCount).toBe(3);
    });

    it("não gera REPEATED_BUYING abaixo do mínimo", () => {
      const trade = createMockEngineTrade({ side: "BUY" });
      const event = createMockObservedTradeEvent({
        trade,
        sequenceInfo: {
          sequenceType: "repeated_buy",
          consecutiveCount: 1, // Abaixo do mínimo de 2
          timeWindowMs: 30000,
          sameOutcome: true,
        },
      });

      const alerts = checkAlerts(event, baseThresholds);

      const repeatedBuying = alerts.find(a => a.type === "REPEATED_BUYING");
      expect(repeatedBuying).toBeUndefined();
    });
  });

  describe("checkAlerts - REPEATED_SELLING", () => {
    it("gera alerta REPEATED_SELLING para vendas consecutivas", () => {
      const trade = createMockEngineTrade({ side: "SELL" });
      const event = createMockObservedTradeEvent({
        trade,
        sequenceInfo: {
          sequenceType: "repeated_sell",
          consecutiveCount: 2,
          timeWindowMs: 30000,
          sameOutcome: true,
        },
      });

      const alerts = checkAlerts(event, baseThresholds);

      const repeatedSelling = alerts.find(a => a.type === "REPEATED_SELLING");
      expect(repeatedSelling).toBeDefined();
      expect(repeatedSelling?.confidence).toBe("inferred");
    });
  });

  describe("checkAlerts - POSITION_INCREASE", () => {
    it("gera alerta POSITION_INCREASE para aumento significativo", () => {
      const trade = createMockEngineTrade({ side: "BUY", size: "50.0" });
      const event = createMockObservedTradeEvent({
        trade,
        positionChange: {
          changeType: "increase",
          previousSize: "100.0",
          newSize: "150.0", // 50% increase
          outcome: "Team A",
          confidence: "inferred",
          evidence: ["BUY of 50.0 added to existing 100.0"],
        },
      });

      const alerts = checkAlerts(event, baseThresholds);

      const positionIncrease = alerts.find(a => a.type === "POSITION_INCREASE");
      expect(positionIncrease).toBeDefined();
      expect(positionIncrease?.metadata?.increasePercent).toBe(50);
    });
  });

  describe("checkAlerts - POSITION_REDUCTION", () => {
    it("gera alerta POSITION_REDUCTION para redução significativa", () => {
      const trade = createMockEngineTrade({ side: "SELL", size: "60.0" });
      const event = createMockObservedTradeEvent({
        trade,
        positionChange: {
          changeType: "decrease",
          previousSize: "100.0",
          newSize: "40.0", // 60% reduction
          outcome: "Team A",
          confidence: "inferred",
          evidence: ["SELL of 60.0 reduced position from 100.0"],
        },
      });

      const alerts = checkAlerts(event, baseThresholds);

      const positionReduction = alerts.find(a => a.type === "POSITION_REDUCTION");
      expect(positionReduction).toBeDefined();
      expect(positionReduction?.metadata?.reductionPercent).toBe(60);
    });
  });

  describe("checkAlerts - POSSIBLE_POSITION_REVERSAL", () => {
    it("gera alerta POSSIBLE_POSITION_REVERSAL com confidence uncertain", () => {
      const trade = createMockEngineTrade({ side: "BUY" });
      const event = createMockObservedTradeEvent({
        trade,
        positionChange: {
          changeType: "possible_reversal",
          previousSize: "100.0",
          newSize: "150.0",
          outcome: "Team B", // Outcome oposto
          confidence: "uncertain",
          evidence: ["Buy observed while holding position - possible reversal or hedge"],
        },
      });

      const alerts = checkAlerts(event, baseThresholds);

      const reversal = alerts.find(a => a.type === "POSSIBLE_POSITION_REVERSAL");
      expect(reversal).toBeDefined();
      expect(reversal?.confidence).toBe("uncertain");
      expect(reversal?.metadata?.warning).toContain("NOT confirmation");
    });
  });

  describe("checkAlerts - WATCHED_WALLET_ACTIVITY", () => {
    it("gera alerta WATCHED_WALLET_ACTIVITY para carteira manual", () => {
      const wallet = createMockMonitoredWallet({ source: "manual" });
      const trade = createMockEngineTrade();
      const event = createMockObservedTradeEvent({ trade, wallet });

      const alerts = checkAlerts(event, baseThresholds);

      const watched = alerts.find(a => a.type === "WATCHED_WALLET_ACTIVITY");
      expect(watched).toBeDefined();
      expect(watched?.confidence).toBe("confirmed");
    });

    it("não gera WATCHED_WALLET_ACTIVITY para carteira automática", () => {
      const wallet = createMockMonitoredWallet({ source: "automatic" });
      const trade = createMockEngineTrade();
      const event = createMockObservedTradeEvent({ trade, wallet });

      const alerts = checkAlerts(event, baseThresholds);

      const watched = alerts.find(a => a.type === "WATCHED_WALLET_ACTIVITY");
      expect(watched).toBeUndefined();
    });

    it("respeita threshold enableWatchedWalletAlert", () => {
      const wallet = createMockMonitoredWallet({ source: "manual" });
      const trade = createMockEngineTrade();
      const event = createMockObservedTradeEvent({ trade, wallet });

      const thresholds = { ...baseThresholds, enableWatchedWalletAlert: false };
      const alerts = checkAlerts(event, thresholds);

      const watched = alerts.find(a => a.type === "WATCHED_WALLET_ACTIVITY");
      expect(watched).toBeUndefined();
    });
  });

  describe("checkAlerts - AUTO_DISCOVERED_WALLET_ACTIVITY", () => {
    it("gera alerta AUTO_DISCOVERED_WALLET_ACTIVITY para carteira automática", () => {
      const wallet = createMockMonitoredWallet({ source: "automatic" });
      const trade = createMockEngineTrade();
      const event = createMockObservedTradeEvent({ trade, wallet });

      const alerts = checkAlerts(event, baseThresholds);

      const auto = alerts.find(a => a.type === "AUTO_DISCOVERED_WALLET_ACTIVITY");
      expect(auto).toBeDefined();
      expect(auto?.confidence).toBe("inferred");
    });
  });

  describe("checkAlerts - NEW_WALLET_DETECTED", () => {
    it("gera alerta NEW_WALLET_DETECTED para primeiro trade", () => {
      const wallet = createMockMonitoredWallet({
        tradeCount: 1,
        metrics: {
          totalTradesObserved: 1,
          totalBuys: 0,
          totalSells: 0,
          totalBuyVolume: "0",
          totalSellVolume: "0",
          lastTradeAt: null,
          averageLatencyMs: null,
          p95LatencyMs: null,
          tradesPerMinute: 0,
          requestsPerMinute: 0,
          errorRate: 0,
          coverageGaps: 0,
          lastAlertAt: null,
        },
      });
      const trade = createMockEngineTrade();
      const event = createMockObservedTradeEvent({ trade, wallet });

      const alerts = checkAlerts(event, baseThresholds);

      const newWallet = alerts.find(a => a.type === "NEW_WALLET_DETECTED");
      expect(newWallet).toBeDefined();
      expect(newWallet?.confidence).toBe("confirmed");
    });
  });

  describe("checkAlerts - COVERAGE_GAP_DETECTED", () => {
    it("gera alerta COVERAGE_GAP_DETECTED quando há gap", () => {
      const market = createMockMonitoredMarket({ consecutiveEmptyFetches: 15 });
      const trade = createMockEngineTrade();
      const event = createMockObservedTradeEvent({ trade, market, coverageGap: true });

      const alerts = checkAlerts(event, baseThresholds);

      const gap = alerts.find(a => a.type === "COVERAGE_GAP_DETECTED");
      expect(gap).toBeDefined();
      expect(gap?.confidence).toBe("inferred");
      expect(gap?.dataStatus).toBe("delayed");
    });
  });

  describe("checkAlerts - HIGH_LATENCY_DETECTED", () => {
    it("gera alerta HIGH_LATENCY_DETECTED para latência alta", () => {
      const trade = createMockEngineTrade({ observedLatencyMs: 120000 }); // 2 min
      const event = createMockObservedTradeEvent({ trade });

      const thresholds = { ...baseThresholds, highLatencyThresholdMs: 60000 };
      const alerts = checkAlerts(event, thresholds);

      const highLatency = alerts.find(a => a.type === "HIGH_LATENCY_DETECTED");
      expect(highLatency).toBeDefined();
      expect(highLatency?.confidence).toBe("confirmed");
      expect(highLatency?.metadata?.latencyMs).toBe(120000);
    });
  });

  describe("múltiplos alertas", () => {
    it("pode gerar múltiplos alertas para um evento", () => {
      // Trade grande + carteira manual + primeiro trade
      const wallet = createMockMonitoredWallet({
        source: "manual",
        tradeCount: 1,
        metrics: {
          totalTradesObserved: 1,
          totalBuys: 0,
          totalSells: 0,
          totalBuyVolume: "0",
          totalSellVolume: "0",
          lastTradeAt: null,
          averageLatencyMs: null,
          p95LatencyMs: null,
          tradesPerMinute: 0,
          requestsPerMinute: 0,
          errorRate: 0,
          coverageGaps: 0,
          lastAlertAt: null,
        },
      });
      const trade = createMockEngineTrade({ size: "200.0", price: "10.0", side: "BUY" }); // 2000 USD
      const event = createMockObservedTradeEvent({ trade, wallet, tradeType: "BUY" });

      const alerts = checkAlerts(event, baseThresholds);

      expect(alerts.length).toBeGreaterThanOrEqual(2);
      const types = alerts.map(a => a.type);
      expect(types).toContain("LARGE_BUY");
      expect(types).toContain("WATCHED_WALLET_ACTIVITY");
      expect(types).toContain("NEW_WALLET_DETECTED");
    });
  });

  describe("estrutura do alerta", () => {
    it("todos os alertas têm campos obrigatórios", () => {
      const trade = createMockEngineTrade({ size: "200.0", price: "10.0" });
      const event = createMockObservedTradeEvent({ trade });
      const alerts = checkAlerts(event, baseThresholds);

      for (const alert of alerts) {
        expect(alert.id).toBeDefined();
        expect(alert.type).toBeDefined();
        expect(alert.wallet.address).toBeDefined();
        expect(alert.wallet.source).toBeDefined();
        expect(alert.market.conditionId).toBeDefined();
        expect(alert.value.amount).toBeDefined();
        expect(alert.tradeTimestamp).toBeDefined();
        expect(alert.detectedAt).toBeDefined();
        expect(Array.isArray(alert.evidence)).toBe(true);
        expect(alert.provenance.source_id).toBeDefined();
        expect(["confirmed", "inferred", "uncertain"]).toContain(alert.confidence);
        expect(["live", "delayed", "stale", "checkpoint_recovered"]).toContain(alert.dataStatus);
      }
    });
  });

  describe("funções de consulta", () => {
    beforeEach(async () => {
      // Limpa arquivos de alerta de teste
      const fs = await import("node:fs/promises");
      const path = await import("node:path");
      const alertsPath = path.join(process.cwd(), ".dev", "live-monitor", "live-monitor-alerts.jsonl");
      try {
        await fs.unlink(alertsPath);
      } catch {
        // Ignora
      }
    });

    it("getRecentAlerts retorna array vazio quando não há alertas", async () => {
      const alerts = await getRecentAlerts(10);
      expect(alerts).toEqual([]);
    });

    it("getAlertStats retorna estrutura correta", async () => {
      const stats = await getAlertStats();

      expect(stats.total).toBeDefined();
      expect(stats.byType).toBeDefined();
      expect(stats.bySource).toBeDefined();
      expect(stats.byConfidence).toBeDefined();
      expect(stats.last24h).toBeDefined();
    });
  });
});