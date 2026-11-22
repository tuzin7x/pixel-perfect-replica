import type { TradeRecord } from "./wallet-engine";
import type { LiveMonitorConfig, LiveMonitorMetrics, MonitoredMarket } from "./live-monitor";

/** Pure monitoring helpers extracted without changing runtime behavior. */
/**
 * Gera um ID único estável.
 */
export function generateId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

/**
 * Gera chave de deduplicação para um trade.
 * Usa transaction_hash + condition_id + token_id como identificador único.
 * Baseado na análise de que o mesmo transaction_hash pode aparecer
 * em diferentes condition_ids ou token_ids.
 */
export function createTradeKey(trade: TradeRecord): string {
  return `${trade.transaction_hash}:${trade.condition_id}:${trade.token_id}`;
}

/**
 * Mantém o Set de seenTradeKeys dentro de um limite razoável.
 * Mantém as chaves mais recentes (last 50,000).
 */
export function trimSeenKeys(seenKeys: Set<string>, maxKeys = 50_000): void {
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
export function calculateAdaptiveInterval(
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
export function getMarketPriority(market: MonitoredMarket): "live" | "pre_live" | "inactive" {
  if (market.isLive) return "live";
  if (market.matchStartTime) {
    const timeToStart = new Date(market.matchStartTime).getTime() - Date.now();
    if (timeToStart > 0 && timeToStart < 3600_000) return "pre_live"; // < 1h
  }
  return "inactive";
}

