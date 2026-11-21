/**
 * 7x Wallet Alert Engine (Etapa 2B.3) — alertas locais para monitoramento de carteiras.
 *
 * Server-side only. Gera alertas estruturados baseados em critérios configuráveis.
 * Não envia notificações externas - alertas são consultáveis localmente.
 *
 * Integra com Live Monitor e prepara para futura integração com Pro Terminal.
 */
import { type ObservedTradeEvent, type MonitoredWallet } from "./live-monitor";
import { type EngineTrade } from "./wallet-engine";
import { type WalletSource } from "./wallet-storage";

/**
 * Tipos de alerta suportados.
 */
export type AlertType =
  | "LARGE_BUY"
  | "LARGE_SELL"
  | "UNUSUAL_VOLUME"
  | "REPEATED_BUYING"
  | "REPEATED_SELLING"
  | "POSITION_INCREASE"
  | "POSITION_REDUCTION"
  | "POSSIBLE_POSITION_REVERSAL"
  | "WATCHED_WALLET_ACTIVITY"
  | "AUTO_DISCOVERED_WALLET_ACTIVITY"
  | "NEW_WALLET_DETECTED"
  | "COVERAGE_GAP_DETECTED"
  | "HIGH_LATENCY_DETECTED";

/**
 * Nível de confiança na interpretação do alerta.
 */
export type AlertConfidence = "confirmed" | "inferred" | "uncertain";

/**
 * Configuração de thresholds para alertas.
 * Valores são de desenvolvimento e devem ser ajustados para produção.
 */
export interface AlertThresholds {
  /** Valor mínimo em USD para considerar LARGE_BUY/SELL */
  largeTradeUsd: number;
  /** Multiplicador de volume usual para UNUSUAL_VOLUME */
  unusualVolumeMultiplier: number;
  /** Mínimo de trades consecutivos para REPEATED_BUYING/SELLING */
  repeatedTradesMinCount: number;
  /** Janela de tempo em ms para considerar trades consecutivos */
  repeatedTradesTimeWindowMs: number;
  /** Mínimo de aumento de posição para POSITION_INCREASE */
  positionIncreaseMinPercent: number;
  /** Mínimo de redução de posição para POSITION_REDUCTION */
  positionReductionMinPercent: number;
  /** Habilita alerta de WATCHED_WALLET_ACTIVITY */
  enableWatchedWalletAlert: boolean;
  /** Habilita alerta de AUTO_DISCOVERED_WALLET_ACTIVITY */
  enableAutoDiscoveredWalletAlert: boolean;
  /** Habilita alerta de COVERAGE_GAP_DETECTED */
  enableCoverageGapAlert: boolean;
  /** Threshold de latência em ms para HIGH_LATENCY_DETECTED */
  highLatencyThresholdMs: number;
}

/**
 * Thresholds padrão de desenvolvimento.
 * NÃO são indicadores de habilidade preditiva - apenas parâmetros operacionais.
 */
export const DEFAULT_ALERT_THRESHOLDS: AlertThresholds = {
  largeTradeUsd: 10_000, // $10k
  unusualVolumeMultiplier: 3.0,
  repeatedTradesMinCount: 3,
  repeatedTradesTimeWindowMs: 5 * 60 * 1000, // 5 minutos
  positionIncreaseMinPercent: 50, // 50%
  positionReductionMinPercent: 50, // 50%
  enableWatchedWalletAlert: true,
  enableAutoDiscoveredWalletAlert: true,
  enableCoverageGapAlert: true,
  highLatencyThresholdMs: 60_000, // 1 minuto
};

/**
 * Alerta gerado pelo sistema.
 */
export interface WalletAlert {
  /** Identificador único e estável */
  id: string;
  /** Tipo do evento */
  type: AlertType;
  /** Carteira que originou o alerta */
  wallet: {
    address: string;
    label?: string;
    source: WalletSource;
  };
  /** Mercado e conditionId */
  market: {
    conditionId: string;
    marketUrl: string;
  };
  /** Partida e outcome, se verificados */
  match?: {
    matchId: string;
    teamA: string;
    teamB: string;
    outcome: string;
    map?: string;
    score?: string;
  };
  /** Valor observado e unidades */
  value: {
    amount: string; // Valor em USD ou moeda do mercado
    size: string; // Tamanho da posição
    price: string; // Preço
    currency: "USD" | "USDC" | "UNKNOWN";
  };
  /** Timestamp da negociação (da fonte) */
  tradeTimestamp: string;
  /** Timestamp de detecção pelo 7x */
  detectedAt: string;
  /** Evidências utilizadas para o alerta */
  evidence: string[];
  /** Source URL e provenance */
  provenance: {
    source_id: string;
    source_url: string;
    fetched_at: string;
  };
  /** Nível de confiança na interpretação */
  confidence: AlertConfidence;
  /** Status de atualização dos dados */
  dataStatus: "live" | "delayed" | "stale" | "checkpoint_recovered";
  /** Metadados adicionais específicos do tipo */
  metadata?: Record<string, unknown>;
}

/**
 * Contexto para verificação de alertas.
 */
interface AlertContext {
  event: ObservedTradeEvent;
  thresholds: AlertThresholds;
  allWallets: Map<string, MonitoredWallet>;
  recentEvents: ObservedTradeEvent[];
}

/**
 * Gera um ID único para alerta.
 */
function generateAlertId(type: AlertType): string {
  return `alert-${type.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Calcula valor em USD de um trade.
 */
function calculateTradeValueUsd(trade: EngineTrade): number {
  const size = parseFloat(trade.size);
  const price = parseFloat(trade.price);
  if (!Number.isFinite(size) || !Number.isFinite(price)) return 0;
  return size * price;
}

/**
 * Obtém volume usual de uma carteira (média móvel simples).
 */
function getUsualVolume(wallet: MonitoredWallet, recentEvents: ObservedTradeEvent[]): number {
  const walletEvents = recentEvents
    .filter(e => e.wallet.address === wallet.address)
    .slice(-20); // Últimos 20 trades

  if (walletEvents.length === 0) return 0;

  const volumes = walletEvents
    .map(e => calculateTradeValueUsd(e.trade))
    .filter(v => v > 0);

  if (volumes.length === 0) return 0;

  return volumes.reduce((a, b) => a + b, 0) / volumes.length;
}

/**
 * Verifica se a carteira está na watchlist manual.
 */
function isWatchedWallet(wallet: MonitoredWallet): boolean {
  return wallet.source === "manual";
}

/**
 * Verifica se a carteira foi descoberta automaticamente.
 */
function isAutoDiscoveredWallet(wallet: MonitoredWallet): boolean {
  return wallet.source === "automatic";
}

/**
 * Verifica LARGE_BUY.
 */
function checkLargeBuy(context: AlertContext): WalletAlert | null {
  const { event, thresholds } = context;
  if (event.tradeType !== "BUY") return null;

  const valueUsd = calculateTradeValueUsd(event.trade);
  if (valueUsd < thresholds.largeTradeUsd) return null;

  const walletObj: WalletAlert["wallet"] = {
    address: event.wallet.address,
    source: event.wallet.source,
  };
  if (event.wallet.label !== undefined) walletObj.label = event.wallet.label;

  return {
    id: generateAlertId("LARGE_BUY"),
    type: "LARGE_BUY",
    wallet: walletObj,
    market: {
      conditionId: event.market.conditionId,
      marketUrl: event.market.marketUrl,
    },
    value: {
      amount: valueUsd.toFixed(2),
      size: event.trade.size,
      price: event.trade.price,
      currency: "USD",
    },
    tradeTimestamp: event.trade.timestamp,
    detectedAt: event.detectedAt,
    evidence: [`Buy trade of $${valueUsd.toFixed(2)} exceeds threshold of $${thresholds.largeTradeUsd}`],
    provenance: event.trade,
    confidence: "confirmed",
    dataStatus: "live",
    metadata: { thresholdUsd: thresholds.largeTradeUsd },
  };
}

/**
 * Verifica LARGE_SELL.
 */
function checkLargeSell(context: AlertContext): WalletAlert | null {
  const { event, thresholds } = context;
  if (event.tradeType !== "SELL") return null;

  const valueUsd = calculateTradeValueUsd(event.trade);
  if (valueUsd < thresholds.largeTradeUsd) return null;

  const walletObj: WalletAlert["wallet"] = {
    address: event.wallet.address,
    source: event.wallet.source,
  };
  if (event.wallet.label !== undefined) walletObj.label = event.wallet.label;

  return {
    id: generateAlertId("LARGE_SELL"),
    type: "LARGE_SELL",
    wallet: walletObj,
    market: {
      conditionId: event.market.conditionId,
      marketUrl: event.market.marketUrl,
    },
    value: {
      amount: valueUsd.toFixed(2),
      size: event.trade.size,
      price: event.trade.price,
      currency: "USD",
    },
    tradeTimestamp: event.trade.timestamp,
    detectedAt: event.detectedAt,
    evidence: [`Sell trade of $${valueUsd.toFixed(2)} exceeds threshold of $${thresholds.largeTradeUsd}`],
    provenance: event.trade,
    confidence: "confirmed",
    dataStatus: "live",
    metadata: { thresholdUsd: thresholds.largeTradeUsd },
  };
}

/**
 * Verifica UNUSUAL_VOLUME.
 */
function checkUnusualVolume(context: AlertContext): WalletAlert | null {
  const { event, thresholds, allWallets } = context;

  const wallet = allWallets.get(event.wallet.address);
  if (!wallet) return null;

  const usualVolume = getUsualVolume(wallet, context.recentEvents);
  if (usualVolume === 0) return null; // Sem histórico

  const currentValue = calculateTradeValueUsd(event.trade);
  if (currentValue < usualVolume * thresholds.unusualVolumeMultiplier) return null;

  const walletObj: WalletAlert["wallet"] = {
    address: event.wallet.address,
    source: event.wallet.source,
  };
  if (event.wallet.label !== undefined) walletObj.label = event.wallet.label;

  return {
    id: generateAlertId("UNUSUAL_VOLUME"),
    type: "UNUSUAL_VOLUME",
    wallet: walletObj,
    market: {
      conditionId: event.market.conditionId,
      marketUrl: event.market.marketUrl,
    },
    value: {
      amount: currentValue.toFixed(2),
      size: event.trade.size,
      price: event.trade.price,
      currency: "USD",
    },
    tradeTimestamp: event.trade.timestamp,
    detectedAt: event.detectedAt,
    evidence: [
      `Trade value $${currentValue.toFixed(2)} is ${(currentValue / usualVolume).toFixed(1)}x usual volume of $${usualVolume.toFixed(2)}`,
      `Threshold multiplier: ${thresholds.unusualVolumeMultiplier}x`,
    ],
    provenance: event.trade,
    confidence: "inferred",
    dataStatus: "live",
    metadata: {
      usualVolume: usualVolume.toFixed(2),
      multiplier: currentValue / usualVolume,
      thresholdMultiplier: thresholds.unusualVolumeMultiplier,
    },
  };
}

/**
 * Verifica REPEATED_BUYING.
 */
function checkRepeatedBuying(context: AlertContext): WalletAlert | null {
  const { event, thresholds } = context;
  if (!event.sequenceInfo) return null;
  if (event.sequenceInfo.sequenceType !== "repeated_buy") return null;
  if (event.sequenceInfo.consecutiveCount < thresholds.repeatedTradesMinCount) return null;
  if (event.sequenceInfo.timeWindowMs > thresholds.repeatedTradesTimeWindowMs) return null;

  const walletObj: WalletAlert["wallet"] = {
    address: event.wallet.address,
    source: event.wallet.source,
  };
  if (event.wallet.label !== undefined) walletObj.label = event.wallet.label;

  return {
    id: generateAlertId("REPEATED_BUYING"),
    type: "REPEATED_BUYING",
    wallet: walletObj,
    market: {
      conditionId: event.market.conditionId,
      marketUrl: event.market.marketUrl,
    },
    value: {
      amount: calculateTradeValueUsd(event.trade).toFixed(2),
      size: event.trade.size,
      price: event.trade.price,
      currency: "USD",
    },
    tradeTimestamp: event.trade.timestamp,
    detectedAt: event.detectedAt,
    evidence: [
      `${event.sequenceInfo.consecutiveCount} consecutive BUY trades in ${(event.sequenceInfo.timeWindowMs / 60000).toFixed(1)} minutes`,
      `Same outcome: ${event.sequenceInfo.sameOutcome ? "yes" : "no"}`,
    ],
    provenance: event.trade,
    confidence: "inferred",
    dataStatus: "live",
    metadata: {
      consecutiveCount: event.sequenceInfo.consecutiveCount,
      timeWindowMs: event.sequenceInfo.timeWindowMs,
      sameOutcome: event.sequenceInfo.sameOutcome,
    },
  };
}

/**
 * Verifica REPEATED_SELLING.
 */
function checkRepeatedSelling(context: AlertContext): WalletAlert | null {
  const { event, thresholds } = context;
  if (!event.sequenceInfo) return null;
  if (event.sequenceInfo.sequenceType !== "repeated_sell") return null;
  if (event.sequenceInfo.consecutiveCount < thresholds.repeatedTradesMinCount) return null;
  if (event.sequenceInfo.timeWindowMs > thresholds.repeatedTradesTimeWindowMs) return null;

  const walletObj: WalletAlert["wallet"] = {
    address: event.wallet.address,
    source: event.wallet.source,
  };
  if (event.wallet.label !== undefined) walletObj.label = event.wallet.label;

  return {
    id: generateAlertId("REPEATED_SELLING"),
    type: "REPEATED_SELLING",
    wallet: walletObj,
    market: {
      conditionId: event.market.conditionId,
      marketUrl: event.market.marketUrl,
    },
    value: {
      amount: calculateTradeValueUsd(event.trade).toFixed(2),
      size: event.trade.size,
      price: event.trade.price,
      currency: "USD",
    },
    tradeTimestamp: event.trade.timestamp,
    detectedAt: event.detectedAt,
    evidence: [
      `${event.sequenceInfo.consecutiveCount} consecutive SELL trades in ${(event.sequenceInfo.timeWindowMs / 60000).toFixed(1)} minutes`,
      `Same outcome: ${event.sequenceInfo.sameOutcome ? "yes" : "no"}`,
    ],
    provenance: event.trade,
    confidence: "inferred",
    dataStatus: "live",
    metadata: {
      consecutiveCount: event.sequenceInfo.consecutiveCount,
      timeWindowMs: event.sequenceInfo.timeWindowMs,
      sameOutcome: event.sequenceInfo.sameOutcome,
    },
  };
}

/**
 * Verifica POSITION_INCREASE.
 */
function checkPositionIncrease(context: AlertContext): WalletAlert | null {
  const { event, thresholds } = context;
  if (!event.positionChange) return null;
  if (event.positionChange.changeType !== "increase") return null;

  const prevSize = parseFloat(event.positionChange.previousSize ?? "0");
  const newSize = parseFloat(event.positionChange.newSize ?? "0");
  if (prevSize === 0) return null;

  const increasePercent = ((newSize - prevSize) / prevSize) * 100;
  if (increasePercent < thresholds.positionIncreaseMinPercent) return null;

  const walletObj: WalletAlert["wallet"] = {
    address: event.wallet.address,
    source: event.wallet.source,
  };
  if (event.wallet.label !== undefined) walletObj.label = event.wallet.label;

  return {
    id: generateAlertId("POSITION_INCREASE"),
    type: "POSITION_INCREASE",
    wallet: walletObj,
    market: {
      conditionId: event.market.conditionId,
      marketUrl: event.market.marketUrl,
    },
    value: {
      amount: calculateTradeValueUsd(event.trade).toFixed(2),
      size: event.trade.size,
      price: event.trade.price,
      currency: "USD",
    },
    tradeTimestamp: event.trade.timestamp,
    detectedAt: event.detectedAt,
    evidence: [
      `Position increased by ${increasePercent.toFixed(1)}% (from ${event.positionChange.previousSize} to ${event.positionChange.newSize})`,
      `Outcome: ${event.positionChange.outcome}`,
      `Confidence: ${event.positionChange.confidence}`,
      ...event.positionChange.evidence,
    ],
    provenance: event.trade,
    confidence: event.positionChange.confidence,
    dataStatus: "live",
    metadata: {
      increasePercent,
      previousSize: event.positionChange.previousSize,
      newSize: event.positionChange.newSize,
      outcome: event.positionChange.outcome,
    },
  };
}

/**
 * Verifica POSITION_REDUCTION.
 */
function checkPositionReduction(context: AlertContext): WalletAlert | null {
  const { event, thresholds } = context;
  if (!event.positionChange) return null;
  if (event.positionChange.changeType !== "decrease") return null;

  const prevSize = parseFloat(event.positionChange.previousSize ?? "0");
  const newSize = parseFloat(event.positionChange.newSize ?? "0");
  if (prevSize === 0) return null;

  const reductionPercent = ((prevSize - newSize) / prevSize) * 100;
  if (reductionPercent < thresholds.positionReductionMinPercent) return null;

  const walletObj: WalletAlert["wallet"] = {
    address: event.wallet.address,
    source: event.wallet.source,
  };
  if (event.wallet.label !== undefined) walletObj.label = event.wallet.label;

  return {
    id: generateAlertId("POSITION_REDUCTION"),
    type: "POSITION_REDUCTION",
    wallet: walletObj,
    market: {
      conditionId: event.market.conditionId,
      marketUrl: event.market.marketUrl,
    },
    value: {
      amount: calculateTradeValueUsd(event.trade).toFixed(2),
      size: event.trade.size,
      price: event.trade.price,
      currency: "USD",
    },
    tradeTimestamp: event.trade.timestamp,
    detectedAt: event.detectedAt,
    evidence: [
      `Position reduced by ${reductionPercent.toFixed(1)}% (from ${event.positionChange.previousSize} to ${event.positionChange.newSize})`,
      `Outcome: ${event.positionChange.outcome}`,
      `Confidence: ${event.positionChange.confidence}`,
      ...event.positionChange.evidence,
    ],
    provenance: event.trade,
    confidence: event.positionChange.confidence,
    dataStatus: "live",
    metadata: {
      reductionPercent,
      previousSize: event.positionChange.previousSize,
      newSize: event.positionChange.newSize,
      outcome: event.positionChange.outcome,
    },
  };
}

/**
 * Verifica POSSIBLE_POSITION_REVERSAL.
 */
function checkPossiblePositionReversal(context: AlertContext): WalletAlert | null {
  const { event } = context;
  if (!event.positionChange) return null;
  if (event.positionChange.changeType !== "possible_reversal") return null;

  const walletObj: WalletAlert["wallet"] = {
    address: event.wallet.address,
    source: event.wallet.source,
  };
  if (event.wallet.label !== undefined) walletObj.label = event.wallet.label;

  return {
    id: generateAlertId("POSSIBLE_POSITION_REVERSAL"),
    type: "POSSIBLE_POSITION_REVERSAL",
    wallet: walletObj,
    market: {
      conditionId: event.market.conditionId,
      marketUrl: event.market.marketUrl,
    },
    value: {
      amount: calculateTradeValueUsd(event.trade).toFixed(2),
      size: event.trade.size,
      price: event.trade.price,
      currency: "USD",
    },
    tradeTimestamp: event.trade.timestamp,
    detectedAt: event.detectedAt,
    evidence: [
      `Buy observed while holding existing position - possible reversal or hedge`,
      `Outcome: ${event.positionChange.outcome}`,
      `Confidence: ${event.positionChange.confidence} (NOT confirmed)`,
      ...event.positionChange.evidence,
    ],
    provenance: event.trade,
    confidence: "uncertain",
    dataStatus: "live",
    metadata: {
      warning: "This is NOT confirmation of position reversal. A single buy on opposite outcome could be hedging.",
      previousSize: event.positionChange.previousSize,
      outcome: event.positionChange.outcome,
    },
  };
}

/**
 * Verifica WATCHED_WALLET_ACTIVITY.
 */
function checkWatchedWalletActivity(context: AlertContext): WalletAlert | null {
  const { event, thresholds } = context;
  if (!thresholds.enableWatchedWalletAlert) return null;
  if (!isWatchedWallet(event.wallet)) return null;

  const walletObj: WalletAlert["wallet"] = {
    address: event.wallet.address,
    source: event.wallet.source,
  };
  if (event.wallet.label !== undefined) walletObj.label = event.wallet.label;

  return {
    id: generateAlertId("WATCHED_WALLET_ACTIVITY"),
    type: "WATCHED_WALLET_ACTIVITY",
    wallet: walletObj,
    market: {
      conditionId: event.market.conditionId,
      marketUrl: event.market.marketUrl,
    },
    value: {
      amount: calculateTradeValueUsd(event.trade).toFixed(2),
      size: event.trade.size,
      price: event.trade.price,
      currency: "USD",
    },
    tradeTimestamp: event.trade.timestamp,
    detectedAt: event.detectedAt,
    evidence: [
      `Manually watched wallet executed ${event.tradeType} trade`,
      `Outcome: ${event.trade.outcome}`,
      `Value: $${calculateTradeValueUsd(event.trade).toFixed(2)}`,
    ],
    provenance: event.trade,
    confidence: "confirmed",
    dataStatus: "live",
    metadata: {
      tradeType: event.tradeType,
      outcome: event.trade.outcome,
    },
  };
}

/**
 * Verifica AUTO_DISCOVERED_WALLET_ACTIVITY.
 */
function checkAutoDiscoveredWalletActivity(context: AlertContext): WalletAlert | null {
  const { event, thresholds } = context;
  if (!thresholds.enableAutoDiscoveredWalletAlert) return null;
  if (!isAutoDiscoveredWallet(event.wallet)) return null;

  const walletObj: WalletAlert["wallet"] = {
    address: event.wallet.address,
    source: event.wallet.source,
  };
  if (event.wallet.label !== undefined) walletObj.label = event.wallet.label;

  return {
    id: generateAlertId("AUTO_DISCOVERED_WALLET_ACTIVITY"),
    type: "AUTO_DISCOVERED_WALLET_ACTIVITY",
    wallet: walletObj,
    market: {
      conditionId: event.market.conditionId,
      marketUrl: event.market.marketUrl,
    },
    value: {
      amount: calculateTradeValueUsd(event.trade).toFixed(2),
      size: event.trade.size,
      price: event.trade.price,
      currency: "USD",
    },
    tradeTimestamp: event.trade.timestamp,
    detectedAt: event.detectedAt,
    evidence: [
      `Auto-discovered wallet executed ${event.tradeType} trade`,
      `Outcome: ${event.trade.outcome}`,
      `Value: $${calculateTradeValueUsd(event.trade).toFixed(2)}`,
      `Markets observed: ${event.wallet.marketsObserved.join(", ")}`,
    ],
    provenance: event.trade,
    confidence: "inferred",
    dataStatus: "live",
    metadata: {
      tradeType: event.tradeType,
      outcome: event.trade.outcome,
      marketsObserved: event.wallet.marketsObserved,
    },
  };
}

/**
 * Verifica NEW_WALLET_DETECTED.
 */
function checkNewWalletDetected(context: AlertContext): WalletAlert | null {
  const { event } = context;

  // Se é o primeiro trade observado desta carteira
  if (event.wallet.metrics.totalTradesObserved === 1) {
    const walletObj: WalletAlert["wallet"] = {
      address: event.wallet.address,
      source: event.wallet.source,
    };
    if (event.wallet.label !== undefined) walletObj.label = event.wallet.label;

    return {
      id: generateAlertId("NEW_WALLET_DETECTED"),
      type: "NEW_WALLET_DETECTED",
      wallet: walletObj,
      market: {
        conditionId: event.market.conditionId,
        marketUrl: event.market.marketUrl,
      },
      value: {
        amount: calculateTradeValueUsd(event.trade).toFixed(2),
        size: event.trade.size,
        price: event.trade.price,
        currency: "USD",
      },
      tradeTimestamp: event.trade.timestamp,
      detectedAt: event.detectedAt,
      evidence: [
        `First trade observed for this wallet during monitoring`,
        `Source: ${event.wallet.source}`,
        `Trade: ${event.tradeType} ${event.trade.outcome} @ ${event.trade.price}`,
      ],
      provenance: event.trade,
      confidence: "confirmed",
      dataStatus: "live",
      metadata: {
        source: event.wallet.source,
        firstTrade: true,
      },
    };
  }

  return null;
}

/**
 * Verifica COVERAGE_GAP_DETECTED.
 */
function checkCoverageGap(context: AlertContext): WalletAlert | null {
  const { event, thresholds } = context;
  if (!thresholds.enableCoverageGapAlert) return null;
  if (!event.coverageGap) return null;

  const walletObj: WalletAlert["wallet"] = {
    address: event.wallet.address,
    source: event.wallet.source,
  };
  if (event.wallet.label !== undefined) walletObj.label = event.wallet.label;

  return {
    id: generateAlertId("COVERAGE_GAP_DETECTED"),
    type: "COVERAGE_GAP_DETECTED",
    wallet: walletObj,
    market: {
      conditionId: event.market.conditionId,
      marketUrl: event.market.marketUrl,
    },
    value: {
      amount: "0",
      size: "0",
      price: "0",
      currency: "USD",
    },
    tradeTimestamp: event.detectedAt,
    detectedAt: event.detectedAt,
    evidence: [
      `Market ${event.market.conditionId} had ${event.market.consecutiveEmptyFetches} consecutive empty fetches`,
      `Possible trades missed due to pagination or rate limits`,
    ],
    provenance: {
      source_id: "polymarket-data-api-v2",
      source_url: `${event.market.conditionId}`,
      fetched_at: event.detectedAt,
    },
    confidence: "inferred",
    dataStatus: "delayed",
    metadata: {
      consecutiveEmptyFetches: event.market.consecutiveEmptyFetches,
      warning: "Coverage gap detected - some trades may not have been observed",
    },
  };
}

/**
 * Verifica HIGH_LATENCY_DETECTED.
 */
function checkHighLatency(context: AlertContext): WalletAlert | null {
  const { event, thresholds } = context;
  if (event.trade.observedLatencyMs === null) return null;
  if (event.trade.observedLatencyMs < thresholds.highLatencyThresholdMs) return null;

  const walletObj: WalletAlert["wallet"] = {
    address: event.wallet.address,
    source: event.wallet.source,
  };
  if (event.wallet.label !== undefined) walletObj.label = event.wallet.label;

  return {
    id: generateAlertId("HIGH_LATENCY_DETECTED"),
    type: "HIGH_LATENCY_DETECTED",
    wallet: walletObj,
    market: {
      conditionId: event.market.conditionId,
      marketUrl: event.market.marketUrl,
    },
    value: {
      amount: calculateTradeValueUsd(event.trade).toFixed(2),
      size: event.trade.size,
      price: event.trade.price,
      currency: "USD",
    },
    tradeTimestamp: event.trade.timestamp,
    detectedAt: event.detectedAt,
    evidence: [
      `Observation latency: ${event.trade.observedLatencyMs}ms`,
      `Threshold: ${thresholds.highLatencyThresholdMs}ms`,
      `Trade timestamp: ${event.trade.timestamp}`,
      `Received at: ${event.trade.receivedAt}`,
    ],
    provenance: event.trade,
    confidence: "confirmed",
    dataStatus: "delayed",
    metadata: {
      latencyMs: event.trade.observedLatencyMs,
      thresholdMs: thresholds.highLatencyThresholdMs,
    },
  };
}

/**
 * Lista de todos os verificadores de alerta.
 */
const ALERT_CHECKERS: Array<(context: AlertContext) => WalletAlert | null> = [
  checkLargeBuy,
  checkLargeSell,
  checkUnusualVolume,
  checkRepeatedBuying,
  checkRepeatedSelling,
  checkPositionIncrease,
  checkPositionReduction,
  checkPossiblePositionReversal,
  checkWatchedWalletActivity,
  checkAutoDiscoveredWalletActivity,
  checkNewWalletDetected,
  checkCoverageGap,
  checkHighLatency,
];

/**
 * Verifica todos os alertas para um evento.
 * Retorna array de alertas gerados (pode ser vazio).
 *
 * @param event - Evento de trade observado
 * @param thresholds - Thresholds de alerta (usa DEFAULT_ALERT_THRESHOLDS se omitido)
 * @param allWallets - Mapa de todas as carteiras monitoradas
 * @param recentEvents - Eventos recentes para análise de sequência/volume
 * @returns Array de alertas gerados
 */
export function checkAlerts(
  event: ObservedTradeEvent,
  thresholds: AlertThresholds = DEFAULT_ALERT_THRESHOLDS,
  allWallets: Map<string, MonitoredWallet> = new Map(),
  recentEvents: ObservedTradeEvent[] = [],
): WalletAlert[] {
  const context: AlertContext = {
    event,
    thresholds,
    allWallets,
    recentEvents,
  };

  const alerts: WalletAlert[] = [];

  for (const checker of ALERT_CHECKERS) {
    try {
      const alert = checker(context);
      if (alert) {
        alerts.push(alert);
      }
    } catch (error) {
      console.warn(`[WalletAlerts] Checker failed: ${(error as Error).message}`);
    }
  }

  return alerts;
}

/**
 * Obtém alertas recentes do armazenamento local.
 */
export async function getRecentAlerts(limit = 50): Promise<WalletAlert[]> {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");

  const alertsPath = path.join(process.cwd(), ".dev", "live-monitor", "live-monitor-alerts.jsonl");

  try {
    const content = await fs.readFile(alertsPath, "utf-8");
    const lines = content.trim().split("\n").filter(Boolean);
    const alerts = lines.map(line => JSON.parse(line) as WalletAlert);
    return alerts.slice(-limit);
  } catch {
    return [];
  }
}

/**
 * Obtém alertas por tipo.
 */
export async function getAlertsByType(type: AlertType, limit = 50): Promise<WalletAlert[]> {
  const allAlerts = await getRecentAlerts(limit * 2);
  return allAlerts.filter(a => a.type === type).slice(-limit);
}

/**
 * Obtém alertas por carteira.
 */
export async function getAlertsByWallet(address: string, limit = 50): Promise<WalletAlert[]> {
  const allAlerts = await getRecentAlerts(limit * 2);
  const normalized = address.toLowerCase();
  return allAlerts.filter(a => a.wallet.address.toLowerCase() === normalized).slice(-limit);
}

/**
 * Obtém estatísticas de alertas.
 */
export async function getAlertStats(): Promise<{
  total: number;
  byType: Record<AlertType, number>;
  bySource: Record<WalletSource, number>;
  byConfidence: Record<AlertConfidence, number>;
  last24h: number;
}> {
  const allAlerts = await getRecentAlerts(1000);
  const now = Date.now();
  const dayAgo = now - 24 * 60 * 60 * 1000;

  const byType: Record<AlertType, number> = {} as Record<AlertType, number>;
  const bySource: Record<WalletSource, number> = { manual: 0, automatic: 0 };
  const byConfidence: Record<AlertConfidence, number> = { confirmed: 0, inferred: 0, uncertain: 0 };

  for (const alert of allAlerts) {
    byType[alert.type] = (byType[alert.type] ?? 0) + 1;
    bySource[alert.wallet.source] = (bySource[alert.wallet.source] ?? 0) + 1;
    byConfidence[alert.confidence] = (byConfidence[alert.confidence] ?? 0) + 1;
  }

  const last24h = allAlerts.filter(a => new Date(a.detectedAt).getTime() > dayAgo).length;

  return {
    total: allAlerts.length,
    byType,
    bySource,
    byConfidence,
    last24h,
  };
}