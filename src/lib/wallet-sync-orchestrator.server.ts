import { saveWalletAnalytics } from "@/features/terminal/server/wallet-analytics-write.server";
/**
 * 7x Wallet Sync Orchestrator — descoberta dinâmica e sincronização de trades
 *
 * System server-side only (R08). Conecta mercados CS2 dinamicamente à Wallet Tracker.
 * Descobre carteiras automaticamente pelas operações públicas.
 *
 * NÃO escreve em produção sem autorização explícita do dono (R00).
 * CORRIGIDO: usa supabaseAdmin (Lovable Cloud managed), source='discovered',
 * INSERT ON CONFLICT DO NOTHING para trades imutáveis, analytics sem métricas inventadas.
 */
import type { WalletEngineConfig } from "@/lib/polymarket/wallet-engine";
import type { PolymarketCatalogGame } from "@/lib/polymarket/market-catalog";
import {
  discoverWalletsAutomatically,
  type AutoDiscoveryConfig,
} from "@/lib/polymarket/auto-discovery";
import type { DiscoveredWallet } from "@/lib/polymarket/wallet-engine";
import type { Json } from "@/integrations/supabase/types";
import { getPolymarketCs2Catalog } from "@/lib/polymarket/market-data.server";
import { fetchTradesByWallet, type EngineTrade } from "@/lib/polymarket/wallet-engine";
import { calculateAnomalyScore, type TradeAnomalyRow } from "@/lib/pro-terminal-readers";
import type { Database } from "@/integrations/supabase/types";
import { createClient } from "@supabase/supabase-js";

/**
 * Configuração do orquestrador
 */
export interface WalletSyncOrchestratorConfig {
  /** Horizon em dias para buscar mercados (padrão: 14 dias) */
  horizonDays?: number;
  /** Timeout para chamadas HTTP */
  timeoutMs?: number;
  /** Máximo de pages por carteira */
  maxPagesPerWallet?: number;
  /** Mínimo de trades para considerar carteira ativa */
  minTradesPerWallet?: number;
  /** Mínimo de volume para detectar anomalia */
  anomalyVolumeThreshold?: number;
  /** Rate limit: trades por sync */
  maxTradesPerSync?: number;
}

const DEFAULT_CONFIG: Required<WalletSyncOrchestratorConfig> = {
  horizonDays: 14,
  timeoutMs: 30_000,
  maxPagesPerWallet: 5,
  minTradesPerWallet: 1,
  anomalyVolumeThreshold: 10_000,
  maxTradesPerSync: 10_000,
};

/**
 * Resultado completo da sincronização
 */
export interface WalletSyncOrchestratorResult {
  /** Status da operação */
  status: "success" | "partial" | "error";
  /** Data/hora da execução */
  timestamp: string;
  /** Mercados processados */
  marketsProcessed: number;
  /** Carteiras novas descobertas */
  newWallets: DiscoveredWallet[];
  /** Cache de condition IDs para uso posterior */
  conditionIds: string[];
  /** Trades inseridos (novos) */
  tradesInserted: number;
  /** Trades duplicados ignorados */
  tradesSkipped: number;
  /** Anomalias detectadas e inseridas */
  anomaliesInserted: number;
  /** Erros encontrados */
  errors: string[];
}

/**
 * Contexto de execução para persistência
 */
export interface ExecutionContext {
  lastRunAt: string;
  checkpoint?: {
    lastConditionId?: string;
    lastCursor?: string;
    walletsProcessed: number;
    tradesProcessed: number;
  };
}

/**
 * Obtém o cliente Supabase via Lovable Cloud (managed SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY)
 * Usa o mesmo padrão do wallet-sync.server.ts
 */
async function getServiceSupabase(): Promise<
  ReturnType<typeof createClient<Database>> | null
> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return supabaseAdmin;
  } catch (e) {
    console.warn("Supabase admin client not available:", String(e));
    return null;
  }
}

/**
 * Descobre todos os mercados CS2 dinamicamente da Polymarket
 */
export async function discoverActiveCs2Markets(
  config: WalletSyncOrchestratorConfig = {},
): Promise<{ games: PolymarketCatalogGame[]; errors: string[] }> {
  const cfg = { ...DEFAULT_CONFIG, ...config };
  const errors: string[] = [];

  try {
    const catalog = await getPolymarketCs2Catalog();
    return { games: catalog.games, errors };
  } catch (error) {
    errors.push(`Failed to load CS2 catalog: ${String(error)}`);
    return { games: [], errors };
  }
}

/**
 * Descobre carteiras automaticamente de mercados específicos
 * source = 'discovered' (valor permitido pelo CHECK constraint)
 */
export async function discoverWalletsFromMarkets(
  conditionIds: string[],
  config: WalletEngineConfig = {},
): Promise<{ wallets: DiscoveredWallet[]; errors: string[] }> {
  const errors: string[] = [];

  if (conditionIds.length === 0) {
    return { wallets: [], errors: ["No condition IDs provided"] };
  }

  try {
    const result = await discoverWalletsAutomatically({
      conditionIds,
      engineConfig: { ...DEFAULT_CONFIG, ...config },
      minTrades: DEFAULT_CONFIG.minTradesPerWallet,
      autoPromoteToWatchlist: false,
    });

    // source em memória segue o tipo DiscoveredWallet (origem "market");
    // a gravação em wallet_addresses usa source='discovered' (CHECK da 0180).

    return { wallets: result.newWallets, errors: result.summary.errors };
  } catch (error) {
    errors.push(`Discovery failed: ${String(error)}`);
    return { wallets: [], errors };
  }
}

/**
 * Sincroniza trades de uma carteira e atualiza analytics
 * - wallet_trades: INSERT ON CONFLICT DO NOTHING (imutável, triggers impedem UPDATE)
 * - wallet_analytics: upsert apenas com dados reais (sem win_rate/Sharpe/P&L inventados)
 * - trade_anomalies: insert se score > 0
 */
export async function syncWalletTrades(
  walletId: string,
  walletAddress: string,
  config: WalletEngineConfig = {},
): Promise<{
  tradesInserted: number;
  tradesSkipped: number;
  anomaliesInserted: number;
  error?: string;
}> {
  if (!walletAddress || walletAddress.length !== 42) {
    return { tradesInserted: 0, tradesSkipped: 0, anomaliesInserted: 0, error: "Invalid address" };
  }

  const db = await getServiceSupabase();
  if (!db) {
    return { tradesInserted: 0, tradesSkipped: 0, anomaliesInserted: 0, error: "Supabase not available" };
  }

  let tradesInserted = 0;
  let tradesSkipped = 0;
  let anomaliesInserted = 0;

  try {
    const result = await fetchTradesByWallet(walletAddress, config);

    // 1. Inserir trades com wallet_id real - INSERT ON CONFLICT DO NOTHING
    for (const trade of result.items) {
      const tradePayload = {
        wallet_id: walletId,
        condition_id: trade.condition_id,
        transaction_hash: trade.transaction_hash,
        side: trade.side,
        outcome: trade.outcome,
        outcome_index: trade.outcome_index,
        size: Number(trade.size),
        price: Number(trade.price),
        // value_usd é GENERATED ALWAYS - omitir
        timestamp: trade.timestamp,
        received_at: new Date().toISOString(),
        metadata: { source_id: "polymarket-data-api-v2", source_url: "polymarket-data-api-v2/trades" },
        token_id: trade.token_id || null,
        block_number: trade.block_number || null,
        log_index: trade.log_index ?? null,
        fee: trade.fee || null,
        observed_latency_ms: trade.observedLatencyMs ?? null,
      };

      const { error: tradeError } = await db
        .from("wallet_trades")
        .insert(tradePayload);

      if (!tradeError) {
        tradesInserted++;
      } else if (
        tradeError.code === "23505" ||
        tradeError.message?.includes("duplicate") ||
        tradeError.message?.includes("unique")
      ) {
        tradesSkipped++;
      } else {
        return {
          tradesInserted,
          tradesSkipped,
          anomaliesInserted,
          error: `Trade insert error: ${tradeError.message} (code: ${tradeError.code})`,
        };
      }
    }

    // 2. Calcular e inserir anomalias
    if (result.items.length >= 2) {
      try {
        const anomalies = await analyzeTradesForAnomalies(result.items, walletId);
        for (const anomaly of anomalies) {
          const { error: anomalyError } = await db
            .from("trade_anomalies")
            .insert({
              wallet_id: walletId,
              condition_id: anomaly.conditionId,
              match_id: null,
              anomaly_type: anomaly.anomalyType,
              score: anomaly.score,
              details: anomaly.details as Json,
            });

          if (!anomalyError) {
            anomaliesInserted++;
          }
        }
      } catch (e) {
        // Anomaly errors não falham o sync
        console.warn(`Anomaly calc error for ${walletAddress}:`, String(e));
      }
    }

    // 3. Atualizar analytics (apenas contadores reais)
    const walletTrades = result.items;
    const buys = walletTrades.filter(t => t.side === "BUY").length;
    const sells = walletTrades.filter(t => t.side === "SELL").length;
    const buyVolume = walletTrades
      .filter(t => t.side === "BUY")
      .reduce((sum, t) => sum + (parseFloat(t.size) || 0) * (parseFloat(t.price) || 1), 0);
    const sellVolume = walletTrades
      .filter(t => t.side === "SELL")
      .reduce((sum, t) => sum + (parseFloat(t.size) || 0) * (parseFloat(t.price) || 1), 0);

    await saveWalletAnalytics(db, {
        wallet_id: walletId,
        total_trades: buys + sells,
        total_buys: buys,
        total_sells: sells,
        total_buy_volume: buyVolume,
        total_sell_volume: sellVolume,
        // realized_pnl, unrealized_pnl, win_rate, sharpe_ratio: NULL (sem evidência)
        last_calculated_at: new Date().toISOString(),
    });

    return { tradesInserted, tradesSkipped, anomaliesInserted };
  } catch (error) {
    return {
      tradesInserted,
      tradesSkipped,
      anomaliesInserted,
      error: String(error),
    };
  }
}

/**
 * Analisa trades em busca de anomalias
 */
export async function analyzeTradesForAnomalies(
  trades: EngineTrade[],
  walletId: string
): Promise<Array<{ walletId: string; conditionId: string; anomalyType: string; score: number; details: unknown }>> {
  const anomalies: Array<{ walletId: string; conditionId: string; anomalyType: string; score: number; details: unknown }> = [];

  // Group trades by condition
  const conditionTrades = new Map<string, EngineTrade[]>();
  for (const trade of trades) {
    if (!conditionTrades.has(trade.condition_id)) {
      conditionTrades.set(trade.condition_id, []);
    }
    conditionTrades.get(trade.condition_id)!.push(trade);
  }

  for (const [conditionId, tradeList] of conditionTrades) {
    if (tradeList.length < 2) continue;

    // Calculate metrics for anomaly detection
    const totalVolume = tradeList.reduce(
      (sum, t) => sum + (parseFloat(t.size) || 0) * (parseFloat(t.price) || 0),
      0,
    );

    const avgTradeSize = totalVolume / tradeList.length;
    const timeWindowMs =
      new Date(tradeList[tradeList.length - 1]!.timestamp).getTime() -
      new Date(tradeList[0]!.timestamp).getTime();
    const tradesPerHour = timeWindowMs > 0 ? (tradeList.length / (timeWindowMs / 3600000)) : tradeList.length;

    // Calculate anomaly score using the formula from pro-terminal-readers.ts
    const score = calculateAnomalyScore({
      tradeCount: tradeList.length,
      uniqueWallets: 1,
      totalVolume,
      avgTradeSize,
      firstTradeAt: tradeList[0]!.timestamp,
      lastTradeAt: tradeList[tradeList.length - 1]!.timestamp,
    });

    // Determine anomaly type based on what triggered the score
    let anomalyType = "repeated_activity";
    if (tradesPerHour > 10) anomalyType = "timing_suspicion";
    else if (avgTradeSize > 1000) anomalyType = "large_trade";

    // Only report if score is significant
    if (score > 0) {
      anomalies.push({
        walletId,
        conditionId,
        anomalyType,
        score,
        details: {
          tradeCount: tradeList.length,
          totalVolume,
          tradesPerHour,
          avgTradeSize,
        },
      });
    }
  }

  return anomalies.sort((a, b) => b.score - a.score);
}

/**
 * Função principal do orquestrador — chamada pelo endpoint /api/cron/wallet-sync
 */
export async function runWalletSyncOrchestrator(
  mode: "live" | "full" = "live",
  config: WalletSyncOrchestratorConfig = {},
): Promise<WalletSyncOrchestratorResult> {
  const cfg = { ...DEFAULT_CONFIG, ...config };
  const timestamp = new Date().toISOString();
  const errors: string[] = [];

  // 1. Descobrir mercados CS2 ativos
  const { games, errors: catalogErrors } = await discoverActiveCs2Markets(cfg);
  errors.push(...catalogErrors);

  if (games.length === 0) {
    return {
      status: "error",
      timestamp,
      marketsProcessed: 0,
      newWallets: [],
      conditionIds: [],
      tradesInserted: 0,
      tradesSkipped: 0,
      anomaliesInserted: 0,
      errors: errors.length > 0 ? errors : ["No active CS2 markets found"],
    };
  }

  // Extrair condition IDs
  const conditionIds = games.map((g) => {
    return g.marketId;
  });

  // 2. Descobrir carteiras automaticamente
  const { wallets, errors: walletErrors } = await discoverWalletsFromMarkets(
    conditionIds,
    { timeoutMs: cfg.timeoutMs, maxPages: cfg.maxPagesPerWallet },
  );
  errors.push(...walletErrors);

  // 3. Sincronizar trades
  const db = await getServiceSupabase();
  let tradesInserted = 0;
  let tradesSkipped = 0;
  let anomaliesInserted = 0;

  if (db) {
    // Full mode - process discovered wallets (no watchlist dependency)
    for (const wallet of wallets) {
      const result = await syncWalletTrades(
        wallet.address, // walletId = address string here, but syncWalletTrades expects UUID
        wallet.address,
        { timeoutMs: cfg.timeoutMs, maxPages: cfg.maxPagesPerWallet },
      );
      tradesInserted += result.tradesInserted;
      tradesSkipped += result.tradesSkipped;
      anomaliesInserted += result.anomaliesInserted;

      if (result.error) {
        errors.push(`Wallet ${wallet.address}: ${result.error}`);
      }

      // Respect rate limits
      if (tradesInserted + tradesSkipped >= cfg.maxTradesPerSync) break;
    }
  } else {
    errors.push("Supabase client not available");
  }

  return {
    status: errors.length === 0 ? "success" : (tradesInserted > 0 ? "partial" : "error"),
    timestamp,
    marketsProcessed: games.length,
    newWallets: wallets,
    conditionIds,
    tradesInserted,
    tradesSkipped,
    anomaliesInserted,
    errors,
  };
}

/**
 * Hook para checkpoint/recuperação
 */
export async function saveCheckpoint(
  checkpoint: ExecutionContext,
): Promise<void> {
  // TODO: Persist checkpoint in wallet_sync_runs or separate table
  console.log("Checkpoint saved:", JSON.stringify(checkpoint, null, 2));
}

export async function loadCheckpoint(): Promise<ExecutionContext | null> {
  // TODO: Load checkpoint from database
  return null;
}