import { join } from "node:path";
import type { EngineTrade, EngineCheckpoint, WalletEngineConfig } from "./wallet-engine";
import type { WalletSource } from "./wallet-storage";
import type { AutoDiscoveryConfig } from "./auto-discovery";
import type { WalletAlert } from "./wallet-alerts";

/** Monitor types and config, extracted without changing observation logic. */

/**
 * Configuração do Live Monitor.
 */
export interface LiveMonitorConfig {
  /** Condition IDs de mercados CS2 para monitorar */
  conditionIds: string[];
  /** Configuração do engine de coleta */
  engineConfig?: WalletEngineConfig;
  /** Intervalo base de polling em ms (ajustado automaticamente) */
  basePollIntervalMs?: number;
  /** Intervalo mínimo de polling em ms */
  minPollIntervalMs?: number;
  /** Intervalo máximo de polling em ms */
  maxPollIntervalMs?: number;
  /** Máximo de mercados simultâneos */
  maxConcurrentMarkets?: number;
  /** Timeout por requisição em ms */
  requestTimeoutMs?: number;
  /** Habilita descoberta autônoma durante monitoramento */
  enableAutoDiscovery?: boolean;
  /** Configuração da descoberta automática */
  autoDiscoveryConfig?: AutoDiscoveryConfig;
  /** Limite de carteiras a monitorar simultaneamente */
  maxWalletsToTrack?: number;
  /** Intervalo de salvamento de checkpoint em ms */
  checkpointIntervalMs?: number;
  /** Diretório para armazenamento de eventos e checkpoints */
  storageDir?: string;
}

/**
 * Configuração padrão.
 */
export const DEFAULT_LIVE_MONITOR_CONFIG: Required<LiveMonitorConfig> = {
  conditionIds: [],
  engineConfig: {},
  basePollIntervalMs: 30_000, // 30 segundos
  minPollIntervalMs: 10_000, // 10 segundos
  maxPollIntervalMs: 300_000, // 5 minutos
  maxConcurrentMarkets: 5,
  requestTimeoutMs: 30_000,
  enableAutoDiscovery: true,
  autoDiscoveryConfig: { conditionIds: [] },
  maxWalletsToTrack: 100,
  checkpointIntervalMs: 60_000, // 1 minuto
  storageDir: join(process.cwd(), ".dev", "live-monitor"),
};

/**
 * Estado de um mercado sendo monitorado.
 */
export interface MonitoredMarket {
  conditionId: string;
  marketUrl: string;
  lastCursor: string | null;
  lastFetchTime: string | null;
  lastTradeTimestamp: string | null;
  lastTradeId?: string; // ID do último trade observado (para detectar gaps)
  consecutiveEmptyFetches: number;
  consecutiveErrors: number;
  currentPollIntervalMs: number;
  isLive: boolean;
  matchId?: string;
  matchStartTime?: string;
  coverageGap?: number; // Contador de gaps detectados
}

/**
 * Estado de uma carteira sendo monitorada.
 */
export interface MonitoredWallet {
  address: string;
  label?: string;
  source: WalletSource;
  marketsObserved: string[];
  firstSeenAt: string;
  lastActivityAt: string;
  tradeCount: number;
  observedVolume: string;
  knownPositions: Map<string, { conditionId: string; tokenId: string; size: string; avgPrice: string }>;
  metrics: WalletMetrics;
}

/**
 * Métricas de monitoramento de uma carteira.
 */
export interface WalletMetrics {
  totalTradesObserved: number;
  totalBuys: number;
  totalSells: number;
  totalBuyVolume: string;
  totalSellVolume: string;
  lastTradeAt: string | null;
  averageLatencyMs: number | null;
  p95LatencyMs: number | null;
  tradesPerMinute: number;
  requestsPerMinute: number;
  errorRate: number;
  coverageGaps: number;
  lastAlertAt: string | null;
}

/**
 * Evento de trade observado com contexto de monitoramento.
 */
export interface ObservedTradeEvent {
  id: string; // UUID único
  trade: EngineTrade;
  wallet: MonitoredWallet;
  market: MonitoredMarket;
  detectedAt: string;
  tradeType: "BUY" | "SELL";
  sequenceInfo?: TradeSequenceInfo;
  positionChange?: PositionChangeInfo;
  coverageGap?: boolean;
}

/**
 * Informação de sequência de trades.
 */
export interface TradeSequenceInfo {
  sequenceType: "repeated_buy" | "repeated_sell" | "mixed" | "single";
  consecutiveCount: number;
  timeWindowMs: number;
  sameOutcome: boolean;
}

/**
 * Informação de mudança de posição.
 */
export interface PositionChangeInfo {
  changeType: "increase" | "decrease" | "possible_reversal" | "new_position" | "unknown";
  previousSize: string | null;
  newSize: string | null;
  outcome: string;
  confidence: "confirmed" | "inferred" | "uncertain";
  evidence: string[];
}

/**
 * Métricas globais do monitor.
 */
export interface LiveMonitorMetrics {
  startTime: string;
  lastUpdateTime: string;
  marketsMonitored: number;
  walletsTracked: number;
  totalTradesObserved: number;
  totalAlertsGenerated: number;
  totalRequests: number;
  totalErrors: number;
  averageLatencyMs: number;
  p95LatencyMs: number;
  tradesPerMinute: number;
  requestsPerMinute: number;
  errorRate: number;
  coverageGaps: number;
  marketsByPriority: { live: number; pre_live: number; inactive: number };
  walletsBySource: Record<WalletSource, number>;
}

/**
 * Estado completo do Live Monitor para persistência/recuperação.
 */
export interface LiveMonitorState {
  version: number;
  config: LiveMonitorConfig;
  markets: Record<string, MonitoredMarket>;
  wallets: Record<string, MonitoredWallet>;
  recentEvents: ObservedTradeEvent[];
  recentAlerts: WalletAlert[];
  metrics: LiveMonitorMetrics;
  checkpoints: EngineCheckpoint;
  seenTradeKeys: Set<string>; // Deduplication keys across restarts
  isRunning: boolean;
}

