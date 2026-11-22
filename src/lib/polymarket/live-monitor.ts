/**
 * 7x Live Wallet Monitor (Etapa 2B.3) — monitoramento contínuo de carteiras públicas da Polymarket.
 *
 * Server-side only. Mecanismo de monitoramento local, controlável, com inicialização
 * e encerramento seguros. Não depende de interface aberta no navegador.
 *
 * Integra:
 * - Manual Wallet Watchlist (manual-watchlist.ts)
 * - Autonomous Wallet Discovery (auto-discovery.ts)
 * - Polymarket Wallet Data Engine (wallet-engine.ts)
 * - Wallet Storage (wallet-storage.ts)
 *
 * Não escreve no banco de dados, não altera modelos de predição, não afeta ledgers (R08/R11).
 * Todos os eventos carregam provenance (source_id, source_url, fetched_at) per R08.
 */
import { join } from "node:path";
import {
  validateConditionId,
  validateWalletAddress,
  validateStoredWalletAddress,
  calculateLatency,
  type TradeRecord,
  type EngineTrade,
  type WalletEngineConfig,
  type DiscoveredWallet,
  type Provenance,
  fetchTradesByCondition,
  fetchTradesByWallet,
  checkApiHealth,
  type ApiHealthStatus,
  discoverWalletsFromMarket,
  type MarketWalletDiscovery,
  saveEngineCheckpoint,
  loadEngineCheckpoint,
  type EngineCheckpoint,
  TRADES_ENDPOINT,
  parseTradesResponse,
} from "./wallet-engine";
import {
  addStoredWallet,
  listStoredWallets,
  hasStoredWallet,
  type StoredWallet,
  type WalletSource,
} from "./wallet-storage";
import {
  listManualWatchlist,
  isInManualWatchlist,
  type ManualWatchlistEntry,
} from "./manual-watchlist";
import {
  listAutoDiscoveredWallets,
  isAutoDiscovered,
  discoverWalletsAutomatically,
  type AutoDiscoveryConfig,
} from "./auto-discovery";
import { type WalletAlert } from "./wallet-alerts";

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

const STATE_VERSION = 1;
const STATE_FILENAME = "live-monitor-state.json";
const EVENTS_FILENAME = "live-monitor-events.jsonl";
const ALERTS_FILENAME = "live-monitor-alerts.jsonl";
const MAX_RECENT_EVENTS = 10_000;
const MAX_RECENT_ALERTS = 1_000;

/**
 * Gera um ID único estável.
 */
function generateId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

/**
 * Gera chave de deduplicação para um trade.
 * Usa transaction_hash + condition_id + token_id como identificador único.
 * Baseado na análise de que o mesmo transaction_hash pode aparecer
 * em diferentes condition_ids ou token_ids.
 */
function createTradeKey(trade: TradeRecord): string {
  return `${trade.transaction_hash}:${trade.condition_id}:${trade.token_id}`;
}

/**
 * Mantém o Set de seenTradeKeys dentro de um limite razoável.
 * Mantém as chaves mais recentes (last 50,000).
 */
function trimSeenKeys(seenKeys: Set<string>, maxKeys = 50_000): void {
  if (seenKeys.size <= maxKeys) return;
  // Converte para array, pega os últimos maxKeys e recria o Set
  const keys = Array.from(seenKeys);
  seenKeys.clear();
  for (const key of keys.slice(-maxKeys)) {
    seenKeys.add(key);
  }
}

/**
 * Calcula o intervalo de polling adaptativo.
 */
function calculateAdaptiveInterval(
  market: MonitoredMarket,
  config: Required<LiveMonitorConfig>,
  globalMetrics: LiveMonitorMetrics,
): number {
  let interval = market.currentPollIntervalMs;

  // Ajusta baseado em erros consecutivos
  if (market.consecutiveErrors > 0) {
    interval = Math.min(interval * Math.pow(1.5, market.consecutiveErrors), config.maxPollIntervalMs);
  }

  // Ajusta baseado em fetches vazios consecutivos
  if (market.consecutiveEmptyFetches > 3) {
    interval = Math.min(interval * 1.2, config.maxPollIntervalMs);
  } else if (market.consecutiveEmptyFetches === 0 && market.lastTradeTimestamp) {
    // Atividade recente - reduz intervalo
    interval = Math.max(interval * 0.8, config.minPollIntervalMs);
  }

  // Ajusta baseado em rate limiting global
  if (globalMetrics.errorRate > 0.1) {
    interval = Math.min(interval * 1.3, config.maxPollIntervalMs);
  }

  // Limita ao range configurado
  return Math.max(config.minPollIntervalMs, Math.min(config.maxPollIntervalMs, interval));
}

/**
 * Determina prioridade de polling de um mercado.
 */
function getMarketPriority(market: MonitoredMarket): "live" | "pre_live" | "inactive" {
  if (market.isLive) return "live";
  if (market.matchStartTime) {
    const timeToStart = new Date(market.matchStartTime).getTime() - Date.now();
    if (timeToStart > 0 && timeToStart < 3600_000) return "pre_live"; // < 1h
  }
  return "inactive";
}

/**
 * Live Monitor - mecanismo principal de monitoramento contínuo.
 */
export class LiveMonitor {
  private config: Required<LiveMonitorConfig>;
  private markets: Map<string, MonitoredMarket> = new Map();
  private wallets: Map<string, MonitoredWallet> = new Map();
  private recentEvents: ObservedTradeEvent[] = [];
  private recentAlerts: WalletAlert[] = [];
  private metrics: LiveMonitorMetrics;
  private checkpoints: EngineCheckpoint = { lastFetchTime: new Date().toISOString(), totalProcessed: 0 };
  private seenTradeKeys: Set<string> = new Set(); // Deduplication across restarts
  private isRunning = false;
  private abortController: AbortController | null = null;
  private pollTimers: Map<string, NodeJS.Timeout> = new Map();
  private checkpointTimer: NodeJS.Timeout | null = null;
  private storageDir: string;
  private statePath: string;
  private eventsPath: string;
  private alertsPath: string;

  constructor(config: LiveMonitorConfig) {
    this.config = { ...DEFAULT_LIVE_MONITOR_CONFIG, ...config };
    this.storageDir = this.config.storageDir;
    this.statePath = join(this.storageDir, STATE_FILENAME);
    this.eventsPath = join(this.storageDir, EVENTS_FILENAME);
    this.alertsPath = join(this.storageDir, ALERTS_FILENAME);

    this.metrics = {
      startTime: new Date().toISOString(),
      lastUpdateTime: new Date().toISOString(),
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
    };
  }

  /**
   * Inicializa o monitor: carrega estado, configura mercados e carteiras.
   */
  async initialize(): Promise<void> {
    // Garante diretório de storage
    const fs = await import("node:fs/promises");
    await fs.mkdir(this.storageDir, { recursive: true });

    // Tenta carregar estado anterior
    await this.loadState();

    // Se não há mercados configurados, usa conditionIds do config
    if (this.markets.size === 0 && this.config.conditionIds.length > 0) {
      for (const conditionId of this.config.conditionIds) {
        if (!validateConditionId(conditionId)) {
          console.warn(`Invalid condition ID in config: ${conditionId}`);
          continue;
        }
        this.addMarket(conditionId);
      }
    }

    // Carrega carteiras da watchlist manual
    await this.loadManualWatchlist();

    // Carrega carteiras descobertas automaticamente
    await this.loadAutoDiscoveredWallets();

    // Se habilitado, executa descoberta automática inicial
    if (this.config.enableAutoDiscovery && this.config.conditionIds.length > 0) {
      await this.runAutoDiscovery();
    }

    console.log(`[LiveMonitor] Initialized: ${this.markets.size} markets, ${this.wallets.size} wallets`);
  }

  /**
   * Adiciona um mercado para monitoramento.
   */
  private addMarket(conditionId: string): void {
    if (this.markets.has(conditionId)) return;

    const market: MonitoredMarket = {
      conditionId,
      marketUrl: `https://polymarket.com/market/${conditionId}`,
      lastCursor: null,
      lastFetchTime: null,
      lastTradeTimestamp: null,
      consecutiveEmptyFetches: 0,
      consecutiveErrors: 0,
      currentPollIntervalMs: this.config.basePollIntervalMs,
      isLive: false,
    };

    this.markets.set(conditionId, market);
    this.updateMetrics();
  }

  /**
   * Carrega carteiras da watchlist manual.
   */
  private async loadManualWatchlist(): Promise<void> {
    const manualWallets = await listManualWatchlist();

    for (const entry of manualWallets) {
      if (!validateStoredWalletAddress(entry.address)) continue;

      const existing = this.wallets.get(entry.address.toLowerCase());
      if (existing) {
        // Atualiza source se era automático
        if (existing.source === "automatic") {
          existing.source = "manual";
          existing.label = entry.label;
        }
      } else {
        this.wallets.set(entry.address.toLowerCase(), {
          address: entry.address.toLowerCase(),
          label: entry.label,
          source: "manual",
          marketsObserved: [],
          firstSeenAt: entry.addedAt,
          lastActivityAt: entry.addedAt,
          tradeCount: 0,
          observedVolume: "0",
          knownPositions: new Map(),
          metrics: this.createEmptyWalletMetrics(),
        });
      }
    }
  }

  /**
   * Carrega carteiras descobertas automaticamente.
   */
  private async loadAutoDiscoveredWallets(): Promise<void> {
    const autoWallets = await listAutoDiscoveredWallets();

    for (const wallet of autoWallets) {
      if (!validateStoredWalletAddress(wallet.address)) continue;

      const existing = this.wallets.get(wallet.address.toLowerCase());
      if (!existing) {
        this.wallets.set(wallet.address.toLowerCase(), {
          address: wallet.address.toLowerCase(),
          label: `Auto: ${wallet.conditionId ?? "unknown"}`,
          source: "automatic",
          marketsObserved: wallet.marketsObserved ?? [],
          firstSeenAt: wallet.firstSeenAt,
          lastActivityAt: wallet.lastSeenAt,
          tradeCount: wallet.tradeCount,
          observedVolume: wallet.observedVolume ?? "0",
          knownPositions: new Map(),
          metrics: this.createEmptyWalletMetrics(),
        });
      } else if (existing.source === "automatic") {
        // Atualiza métricas da carteira automática existente
        existing.marketsObserved = Array.from(
          new Set([...existing.marketsObserved, ...(wallet.marketsObserved ?? [])])
        );
        existing.tradeCount = Math.max(existing.tradeCount, wallet.tradeCount);
        existing.lastActivityAt = wallet.lastSeenAt > existing.lastActivityAt ? wallet.lastSeenAt : existing.lastActivityAt;
      }
    }
  }

  /**
   * Executa descoberta automática de novas carteiras.
   */
  private async runAutoDiscovery(): Promise<void> {
    if (!this.config.enableAutoDiscovery) return;

    const discoveryConfig: AutoDiscoveryConfig = {
      conditionIds: this.config.conditionIds,
      engineConfig: this.config.engineConfig,
      minTrades: this.config.autoDiscoveryConfig.minTrades ?? 1,
      minObservedVolume: this.config.autoDiscoveryConfig.minObservedVolume ?? 0,
      maxWalletsPerRun: this.config.autoDiscoveryConfig.maxWalletsPerRun ?? 10,
      autoPromoteToWatchlist: false,
    };

    try {
      const result = await discoverWalletsAutomatically(discoveryConfig);
      console.log(`[LiveMonitor] Auto-discovery: ${result.newWallets.length} new, ${result.updatedWallets.length} updated`);

      // Adiciona novas carteiras ao monitor
      for (const wallet of result.newWallets) {
        if (this.wallets.size >= this.config.maxWalletsToTrack) break;

        const address = wallet.address.toLowerCase();
        if (!this.wallets.has(address)) {
          this.wallets.set(address, {
            address,
            label: `Auto: ${wallet.conditionId ?? "unknown"}`,
            source: "automatic",
            marketsObserved: [wallet.conditionId ?? ""],
            firstSeenAt: wallet.firstSeenAt,
            lastActivityAt: wallet.lastSeenAt,
            tradeCount: wallet.tradeCount,
            observedVolume: wallet.observedVolume ?? "0",
            knownPositions: new Map(),
            metrics: this.createEmptyWalletMetrics(),
          });
        }
      }
    } catch (error) {
      console.warn(`[LiveMonitor] Auto-discovery failed: ${(error as Error).message}`);
    }
  }

  /**
   * Cria métricas vazias para uma carteira.
   */
  private createEmptyWalletMetrics(): WalletMetrics {
    return {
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
    };
  }

  /**
   * Inicia o monitoramento contínuo.
   */
  async start(): Promise<void> {
    if (this.isRunning) {
      console.warn("[LiveMonitor] Already running");
      return;
    }

    this.isRunning = true;
    this.abortController = new AbortController();
    this.metrics.startTime = new Date().toISOString();

    // Inicia polling para cada mercado
    for (const conditionId of this.markets.keys()) {
      this.scheduleMarketPoll(conditionId, 0); // primeira leitura imediata
    }

    // Inicia timer de checkpoint
    this.checkpointTimer = setInterval(() => this.saveCheckpoint(), this.config.checkpointIntervalMs);
    this.checkpointTimer.unref();

    console.log("[LiveMonitor] Started");
  }

  /**
   * Para o monitoramento graciosamente.
   */
  async stop(): Promise<void> {
    if (!this.isRunning) {
      console.warn("[LiveMonitor] Not running");
      return;
    }

    this.isRunning = false;

    // Cancela todos os timers
    for (const timer of this.pollTimers.values()) {
      clearTimeout(timer);
    }
    this.pollTimers.clear();

    if (this.checkpointTimer) {
      clearInterval(this.checkpointTimer);
      this.checkpointTimer = null;
    }

    this.abortController?.abort();
    this.abortController = null;

    // Salva checkpoint e estado final (nenhum trade processado fica sem registro)
    await this.saveCheckpoint();
    await this.saveState();

    console.log("[LiveMonitor] Stopped");
  }

  /**
   * Agenda o polling para um mercado.
   */
  private scheduleMarketPoll(conditionId: string, delayMs?: number): void {
    if (!this.isRunning) return;

    const market = this.markets.get(conditionId);
    if (!market) return;

    const interval = delayMs ?? calculateAdaptiveInterval(market, this.config, this.metrics);

    const timer = setTimeout(async () => {
      this.pollTimers.delete(conditionId);
      if (!this.isRunning) return;

      await this.pollMarket(conditionId);

      // Reagenda se ainda estiver rodando
      if (this.isRunning && this.markets.has(conditionId)) {
        this.scheduleMarketPoll(conditionId);
      }
    }, interval);

    this.pollTimers.set(conditionId, timer);
    timer.unref();
  }

  /**
   * Executa polling em um mercado específico.
   */
  private async pollMarket(conditionId: string): Promise<void> {
    const market = this.markets.get(conditionId);
    if (!market) return;

    const startTime = Date.now();
    this.metrics.totalRequests++;

    try {
      const engineConfig: WalletEngineConfig = {
        ...this.config.engineConfig,
        timeoutMs: this.config.requestTimeoutMs,
        maxPages: 1, // Polling incremental: apenas primeira página
      };

      // Polling incremental pelo motor (retry/timeout/dedupe da página), continuando do último cursor.
      const page = await fetchTradesByCondition(conditionId, { ...engineConfig, startCursor: market.lastCursor });
      const trades = page.items;
      const first = trades[0];
      const provenance: Provenance = {
        source_id: first?.source_id ?? "polymarket-data-api-v2",
        source_url: first?.source_url ?? `${TRADES_ENDPOINT}?condition=${conditionId}`,
        fetched_at: first?.fetched_at ?? new Date().toISOString(),
      };

      // Só avança o cursor quando a API devolve um novo; sem próximo cursor, mantém o atual
      // para não voltar ao início e reprocessar (a dedupe por chave cobre qualquer repetição).
      if (page.nextCursor) market.lastCursor = page.nextCursor;
      market.lastFetchTime = new Date().toISOString();
      market.consecutiveErrors = 0;

      if (trades.length === 0) {
        market.consecutiveEmptyFetches++;
      } else {
        market.consecutiveEmptyFetches = 0;

        // Processa cada trade
        const now = new Date().toISOString();
        for (const trade of trades) {
          await this.processTrade(trade, provenance, now, market);
        }

        // Atualiza último timestamp de trade e detecta gaps
        if (trades.length > 0) {
          const latestTrade = trades.reduce((latest, t) =>
            t.timestamp > latest.timestamp ? t : latest
          );
          market.lastTradeTimestamp = latestTrade.timestamp;
          market.lastTradeId = latestTrade.id;

          // Detecta possível gap de cobertura se o cursor mudou drasticamente
          // ou se há trades fora de ordem
          const allTimestamps = trades.map(t => t.timestamp);
          const minTimestamp = Math.min(...allTimestamps.map(t => new Date(t).getTime()));
          const maxTimestamp = Math.max(...allTimestamps.map(t => new Date(t).getTime()));

          // Gap detection: if trades span more than expected window or are out of order
          if (market.lastFetchTime && maxTimestamp < new Date(market.lastFetchTime).getTime() - 60000) {
            // Trades encontrados são mais antigos que o último fetch - possível gap
            market.consecutiveEmptyFetches = market.consecutiveEmptyFetches + 1;
            market.coverageGap = market.coverageGap ?? 0;
            if (market.consecutiveEmptyFetches >= 5) {
              market.coverageGap++;
            }
          }
        }
      }

      // Atualiza métricas de latência
      const latency = Date.now() - startTime;
      this.updateLatencyMetrics(latency);

    } catch (error) {
      if ((error as Error).name === "AbortError") return; // Shutdown
      market.consecutiveErrors++;
      this.metrics.totalErrors++;
      console.warn(`[LiveMonitor] Poll error for ${conditionId}: ${(error as Error).message}`);
    }

    this.metrics.lastUpdateTime = new Date().toISOString();
    this.updateMetrics();
  }

  /**
   * Processa um trade observado.
   */
  private async processTrade(
    trade: TradeRecord,
    provenance: Provenance,
    receivedAt: string,
    market: MonitoredMarket,
  ): Promise<void> {
    // Valida endereço da carteira
    if (!validateStoredWalletAddress(trade.proxy_wallet)) return;

    // Verifica deduplicação persistente
    const tradeKey = createTradeKey(trade);
    if (this.seenTradeKeys.has(tradeKey)) {
      return; // Trade já processado anteriormente
    }
    this.seenTradeKeys.add(tradeKey);
    // Mantém limite para evitar crescimento excessivo
    trimSeenKeys(this.seenTradeKeys);

    const walletAddress = trade.proxy_wallet.toLowerCase();

    // Obtém ou cria carteira monitorada
    let wallet = this.wallets.get(walletAddress);
    const isNewWallet = !wallet;

    if (isNewWallet) {
      // Verifica limite
      if (this.wallets.size >= this.config.maxWalletsToTrack) return;

      const source = await this.determineWalletSource(walletAddress);
      wallet = {
        address: walletAddress,
        source,
        marketsObserved: [market.conditionId],
        firstSeenAt: receivedAt,
        lastActivityAt: receivedAt,
        tradeCount: 0,
        observedVolume: "0",
        knownPositions: new Map(),
        metrics: this.createEmptyWalletMetrics(),
      };
      this.wallets.set(walletAddress, wallet);
    } else {
      // Atualiza mercados observados
      // wallet is defined here because isNewWallet is false
      if (!wallet!.marketsObserved.includes(market.conditionId)) {
        wallet!.marketsObserved.push(market.conditionId);
      }
    }

    // wallet is guaranteed to be defined here
    const monitoredWallet = wallet!;

    // Cria EngineTrade com provenance
    const engineTrade: EngineTrade = {
      ...trade,
      ...provenance,
      receivedAt,
      observedLatencyMs: calculateLatency(trade.timestamp, receivedAt),
    };

    // Detecta tipo de trade
    const tradeType = trade.side;

    // Analisa sequência
    const sequenceInfo = this.analyzeTradeSequence(monitoredWallet, engineTrade);

    // Analisa mudança de posição
    const positionChange = await this.analyzePositionChange(monitoredWallet, engineTrade);

    // Atualiza métricas da carteira
    this.updateWalletMetrics(monitoredWallet, engineTrade, tradeType);

    // Cria evento observado
    const event: ObservedTradeEvent = {
      id: generateId("evt"),
      trade: engineTrade,
      wallet: monitoredWallet,
      market,
      detectedAt: receivedAt,
      tradeType,
      coverageGap: market.consecutiveEmptyFetches > 10,
    };
    if (sequenceInfo !== undefined) event.sequenceInfo = sequenceInfo;
    if (positionChange !== undefined) event.positionChange = positionChange;

    // Adiciona aos eventos recentes
    this.recentEvents.push(event);
    if (this.recentEvents.length > MAX_RECENT_EVENTS) {
      this.recentEvents.shift();
    }

    // Atualiza contadores antes dos efeitos colaterais: a chave já foi marcada como vista,
    // então uma falha ao gravar evento/alerta não pode fazer o trade sumir da contagem.
    wallet!.tradeCount++;
    wallet!.lastActivityAt = receivedAt;
    wallet!.metrics.totalTradesObserved++;

    const volume = parseFloat(trade.size) * parseFloat(trade.price);
    if (Number.isFinite(volume)) {
      wallet!.observedVolume = (parseFloat(wallet!.observedVolume) + volume).toString();
    }

    this.metrics.totalTradesObserved++;

    // Persiste evento
    await this.persistEvent(event);

    // Verifica alertas (uma falha de alerta não derruba o lote de trades)
    try {
      await this.checkAndEmitAlerts(event);
    } catch (error) {
      console.warn(`[LiveMonitor] Alert check failed: ${(error as Error).message}`);
    }

    this.updateMetrics();
  }

  /**
   * Determina a origem da carteira (manual/automatic).
   */
  private async determineWalletSource(address: string): Promise<WalletSource> {
    if (await isInManualWatchlist(address)) return "manual";
    if (await isAutoDiscovered(address)) return "automatic";
    return "automatic"; // Descoberta durante monitoramento
  }

  /**
   * Analisa sequência de trades da carteira.
   */
  private analyzeTradeSequence(wallet: MonitoredWallet, trade: EngineTrade): TradeSequenceInfo | undefined {
    // Implementação simplificada - em produção usaria histórico persistido
    const recentTrades = this.recentEvents
      .filter(e => e.wallet.address === wallet.address)
      .slice(-10);

    if (recentTrades.length === 0) {
      return { sequenceType: "single", consecutiveCount: 1, timeWindowMs: 0, sameOutcome: true };
    }

    // At this point, recentTrades.length >= 1 (guaranteed by early return above)
    // TypeScript doesn't track this, so we use non-null assertions
    const firstOutcome = recentTrades[0]!.trade.outcome;

    let consecutiveBuys = 0;
    let consecutiveSells = 0;
    let sameOutcome = true;

    for (const evt of recentTrades) {
      if (evt.tradeType === "BUY") consecutiveBuys++;
      else consecutiveSells++;

      if (evt.trade.outcome !== firstOutcome) sameOutcome = false;
    }

    // recentTrades.length >= 1 guaranteed
    const lastTrade = recentTrades[recentTrades.length - 1]!;
    const timeWindowMs = new Date(trade.receivedAt).getTime() - new Date(lastTrade.detectedAt).getTime();

    let sequenceType: TradeSequenceInfo["sequenceType"] = "mixed";
    if (consecutiveBuys > 0 && consecutiveSells === 0) sequenceType = "repeated_buy";
    else if (consecutiveSells > 0 && consecutiveBuys === 0) sequenceType = "repeated_sell";

    return {
      sequenceType,
      consecutiveCount: recentTrades.length + 1,
      timeWindowMs,
      sameOutcome,
    };
  }

  /**
   * Analisa mudança de posição baseada em snapshots de posições.
   */
  private async analyzePositionChange(
    wallet: MonitoredWallet,
    trade: EngineTrade,
  ): Promise<PositionChangeInfo | undefined> {
    const positionKey = `${trade.condition_id}:${trade.token_id}`;
    const previousPosition = wallet.knownPositions.get(positionKey);

    const tradeSize = parseFloat(trade.size);
    const tradePrice = parseFloat(trade.price);

    if (!previousPosition) {
      // Nova posição
      wallet.knownPositions.set(positionKey, {
        conditionId: trade.condition_id,
        tokenId: trade.token_id,
        size: trade.size,
        avgPrice: trade.price,
      });

      return {
        changeType: "new_position",
        previousSize: null,
        newSize: trade.size,
        outcome: trade.outcome,
        confidence: "inferred",
        evidence: ["First observed trade for this token"],
      };
    }

    const previousSize = parseFloat(previousPosition.size);
    let newSize: number;
    let changeType: PositionChangeInfo["changeType"];
    let confidence: PositionChangeInfo["confidence"] = "inferred";
    const evidence: string[] = [];

    if (trade.side === "BUY") {
      newSize = previousSize + tradeSize;
      changeType = "increase";
      evidence.push(`BUY of ${trade.size} added to existing ${previousPosition.size}`);
    } else {
      newSize = Math.max(0, previousSize - tradeSize);
      if (newSize === 0) {
        changeType = "decrease";
        evidence.push(`SELL of ${trade.size} closed position`);
      } else if (newSize < previousSize) {
        changeType = "decrease";
        evidence.push(`SELL of ${trade.size} reduced position from ${previousSize}`);
      } else {
        changeType = "unknown";
        evidence.push(`SELL size exceeds known position`);
        confidence = "uncertain";
      }
    }

    // Atualiza posição conhecida
    wallet.knownPositions.set(positionKey, {
      ...previousPosition,
      size: newSize.toString(),
      avgPrice: trade.side === "BUY"
        ? ((previousSize * parseFloat(previousPosition.avgPrice) + tradeSize * tradePrice) / newSize).toString()
        : previousPosition.avgPrice,
    });

    // Detecta possível reversão (compra no outcome oposto)
    if (trade.side === "BUY" && previousSize > 0) {
      // Precisaria verificar se é outcome oposto - simplificado
      changeType = "possible_reversal";
      confidence = "inferred";
      evidence.push("Buy observed while holding position - possible reversal or hedge");
    }

    return {
      changeType,
      previousSize: previousPosition.size,
      newSize: newSize.toString(),
      outcome: trade.outcome,
      confidence,
      evidence,
    };
  }

  /**
   * Atualiza métricas da carteira.
   */
  private updateWalletMetrics(wallet: MonitoredWallet, trade: EngineTrade, tradeType: "BUY" | "SELL"): void {
    wallet.metrics.totalTradesObserved++;
    wallet.metrics.lastTradeAt = trade.receivedAt;

    if (tradeType === "BUY") {
      wallet.metrics.totalBuys++;
      const vol = parseFloat(trade.size) * parseFloat(trade.price);
      if (Number.isFinite(vol)) {
        wallet.metrics.totalBuyVolume = (parseFloat(wallet.metrics.totalBuyVolume) + vol).toString();
      }
    } else {
      wallet.metrics.totalSells++;
      const vol = parseFloat(trade.size) * parseFloat(trade.price);
      if (Number.isFinite(vol)) {
        wallet.metrics.totalSellVolume = (parseFloat(wallet.metrics.totalSellVolume) + vol).toString();
      }
    }

    // Latência
    if (trade.observedLatencyMs !== null) {
      const latencies = this.recentEvents
        .filter(e => e.wallet.address === wallet.address && e.trade.observedLatencyMs !== null)
        .map(e => e.trade.observedLatencyMs!);

      if (latencies.length > 0) {
        wallet.metrics.averageLatencyMs = latencies.reduce((a, b) => a + b, 0) / latencies.length;
        const sorted = [...latencies].sort((a, b) => a - b);
        wallet.metrics.p95LatencyMs = sorted[Math.floor(sorted.length * 0.95)] ?? null;
      }
    }
  }

  /**
   * Atualiza métricas globais de latência.
   */
  private updateLatencyMetrics(latencyMs: number): void {
    const allLatencies = this.recentEvents
      .filter(e => e.trade.observedLatencyMs !== null)
      .map(e => e.trade.observedLatencyMs!);

    if (allLatencies.length > 0) {
      this.metrics.averageLatencyMs = allLatencies.reduce((a, b) => a + b, 0) / allLatencies.length;
      const sorted = [...allLatencies].sort((a, b) => a - b);
      this.metrics.p95LatencyMs = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
    } else {
      this.metrics.averageLatencyMs = 0;
      this.metrics.p95LatencyMs = 0;
    }

    // Trades e requests por minuto (janela de 5 min)
    const fiveMinAgo = Date.now() - 5 * 60 * 1000;
    const recentTrades = this.recentEvents.filter(e => new Date(e.detectedAt).getTime() > fiveMinAgo);
    this.metrics.tradesPerMinute = recentTrades.length / 5;
    this.metrics.requestsPerMinute = this.metrics.totalRequests / Math.max(1, (Date.now() - new Date(this.metrics.startTime).getTime()) / 60000);
    this.metrics.errorRate = this.metrics.totalRequests > 0 ? this.metrics.totalErrors / this.metrics.totalRequests : 0;
  }

  /**
   * Atualiza métricas globais.
   */
  private updateMetrics(): void {
    this.metrics.marketsMonitored = this.markets.size;
    this.metrics.walletsTracked = this.wallets.size;
    this.metrics.lastUpdateTime = new Date().toISOString();

    const marketsByPriority: { live: number; pre_live: number; inactive: number } = { live: 0, pre_live: 0, inactive: 0 };
    for (const market of this.markets.values()) {
      const priority = getMarketPriority(market);
      marketsByPriority[priority]++;
      market.isLive = priority === "live";
    }
    this.metrics.marketsByPriority = marketsByPriority;

    this.metrics.walletsBySource = { manual: 0, automatic: 0 };
    for (const wallet of this.wallets.values()) {
      this.metrics.walletsBySource[wallet.source]++;
    }
  }

  /**
   * Verifica e emite alertas baseados no evento.
   */
  private async checkAndEmitAlerts(event: ObservedTradeEvent): Promise<void> {
    // Importa dinamicamente para evitar dependência circular
    const { checkAlerts, DEFAULT_ALERT_THRESHOLDS } = await import("./wallet-alerts");

    const alerts = checkAlerts(event, DEFAULT_ALERT_THRESHOLDS, this.wallets);

    for (const alert of alerts) {
      this.recentAlerts.push(alert);
      if (this.recentAlerts.length > MAX_RECENT_ALERTS) {
        this.recentAlerts.shift();
      }
      await this.persistAlert(alert);
      this.metrics.totalAlertsGenerated++;
      event.wallet.metrics.lastAlertAt = alert.detectedAt;
    }
  }

  /**
   * Persiste um evento no arquivo JSONL.
   */
  private async persistEvent(event: ObservedTradeEvent): Promise<void> {
    const fs = await import("node:fs/promises");
    const line = JSON.stringify(event) + "\n";
    await fs.appendFile(this.eventsPath, line);
  }

  /**
   * Persiste um alerta no arquivo JSONL.
   */
  private async persistAlert(alert: WalletAlert): Promise<void> {
    const fs = await import("node:fs/promises");
    const line = JSON.stringify(alert) + "\n";
    await fs.appendFile(this.alertsPath, line);
  }

  /**
   * Salva checkpoint do engine.
   */
  private async saveCheckpoint(): Promise<void> {
    this.checkpoints = {
      lastFetchTime: new Date().toISOString(),
      totalProcessed: this.metrics.totalTradesObserved,
    };
    await saveEngineCheckpoint(this.checkpoints);
  }

  /**
   * Salva estado completo do monitor.
   */
  private async saveState(): Promise<void> {
    const fs = await import("node:fs/promises");

    const state: LiveMonitorState = {
      version: STATE_VERSION,
      config: this.config,
      markets: Object.fromEntries(this.markets),
      wallets: Object.fromEntries([...this.wallets].map(([k, w]) => [k, { ...w, knownPositions: Object.fromEntries(w.knownPositions) as unknown as MonitoredWallet["knownPositions"] }])),
      recentEvents: this.recentEvents.slice(-1000), // Salva apenas últimos 1000
      recentAlerts: this.recentAlerts.slice(-100),
      metrics: this.metrics,
      checkpoints: this.checkpoints,
      seenTradeKeys: [...this.seenTradeKeys] as unknown as Set<string>, // Set vira {} no JSON; grava como lista
      isRunning: this.isRunning,
    };

    const tempPath = `${this.statePath}.tmp.${Date.now()}`;
    await fs.writeFile(tempPath, JSON.stringify(state, null, 2));
    await fs.rename(tempPath, this.statePath);
  }

  /**
   * Carrega estado do monitor.
   */
  private async loadState(): Promise<void> {
    const fs = await import("node:fs/promises");

    try {
      const content = await fs.readFile(this.statePath, "utf-8");
      const state = JSON.parse(content) as LiveMonitorState;

      if (state.version !== STATE_VERSION) {
        console.warn(`[LiveMonitor] State version mismatch, starting fresh`);
        return;
      }

      // Restaura mercados
      for (const [key, market] of Object.entries(state.markets)) {
        this.markets.set(key, market);
      }

      // Restaura carteiras
      for (const [key, wallet] of Object.entries(state.wallets)) {
        this.wallets.set(key, {
          ...wallet,
          knownPositions: new Map(Object.entries(wallet.knownPositions ?? {})),
        });
      }

      // Restaura eventos recentes (limitado)
      this.recentEvents = state.recentEvents ?? [];
      this.recentAlerts = state.recentAlerts ?? [];
      this.metrics = state.metrics ?? this.metrics;
      this.checkpoints = state.checkpoints ?? this.checkpoints;

      // Restaura seenTradeKeys com limite de segurança
      // JSON.stringify converte Set para array, então tratamos ambos os formatos
      const rawKeys = state.seenTradeKeys ?? [];
      const keys = rawKeys instanceof Set ? Array.from(rawKeys) : Array.isArray(rawKeys) ? rawKeys : [];
      // Limita a 100,000 chaves para evitar crescimento excessivo
      this.seenTradeKeys = new Set(keys.slice(-100000));

      console.log(`[LiveMonitor] Restored state: ${this.markets.size} markets, ${this.wallets.size} wallets, ${this.recentEvents.length} events, ${this.seenTradeKeys.size} trade keys`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        console.warn(`[LiveMonitor] Failed to load state: ${(error as Error).message}`);
      }
    }
  }

  /**
   * Obtém métricas atuais do monitor.
   */
  getMetrics(): LiveMonitorMetrics {
    return { ...this.metrics };
  }

  /**
   * Obtém mercados monitorados.
   */
  getMarkets(): MonitoredMarket[] {
    return [...this.markets.values()];
  }

  /**
   * Obtém carteiras monitoradas.
   */
  getWallets(): MonitoredWallet[] {
    return [...this.wallets.values()];
  }

  /**
   * Obtém eventos recentes.
   */
  getRecentEvents(limit = 100): ObservedTradeEvent[] {
    return this.recentEvents.slice(-limit);
  }

  /**
   * Obtém alertas recentes.
   */
  getRecentAlerts(limit = 50): WalletAlert[] {
    return this.recentAlerts.slice(-limit);
  }

  /**
   * Verifica se está rodando.
   */
  isActive(): boolean {
    return this.isRunning;
  }
}

// Re-exporta constantes do wallet-tracker para evitar importação circular
export { TRADES_ENDPOINT } from "./wallet-tracker";
export { parseTradesResponse } from "./wallet-tracker";
export { calculateLatency } from "./wallet-engine";
export { validateStoredWalletAddress } from "./wallet-storage";