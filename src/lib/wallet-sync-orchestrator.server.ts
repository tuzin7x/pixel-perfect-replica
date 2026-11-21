/**
 * 7x Wallet Sync Orchestrator — descoberta dinâmica e sincronização de trades
 *
 * System server-side only (R08). Conecta mercados CS2 dinamicamente à Wallet Tracker.
 * Descobre carteiras automaticamente pelas operações públicas.
 *
 * NÃO escreve em produção sem autorização explícita do dono (R00).
 */
import type { WalletEngineConfig } from "@/lib/polymarket/wallet-engine";
import type { PolymarketCatalogGame } from "@/lib/polymarket/market-catalog";
import {
  discoverWalletsAutomatically,
  type AutoDiscoveryConfig,
  type DiscoveredWallet,
} from "@/lib/polymarket/auto-discovery";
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
  /** Trades coletados */
  tradesProcessed: number;
  /** Anomalias detectadas */
  anomaliesDetected: number;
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
 * Obtém o cliente Supabase de serviço
 */
function getServiceSupabase(): ReturnType<
  typeof createClient<Database>
> | null {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseServiceKey) {
    console.warn("Supabase service credentials not configured");
    return null;
  }

  return createClient<Database>(supabaseUrl, supabaseServiceKey, {
    auth: { persistSession: false },
  });
}

/**
 * Descobre todos os mercados CS2 dinamicamente da Polymarket
 */
export async function discoverActiveCs2Markets(
  config: WarehouseSyncOrchestratorConfig = {},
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

    return { wallets: result.newWallets, errors: result.summary.errors };
  } catch (error) {
    errors.push(`Discovery failed: ${String(error)}`);
    return { wallets: [], errors };
  }
}

/**
 * Sincroniza trades de uma carteira e atualiza analytics
 */
export async function syncWalletTrades(
  walletId: string,
  walletAddress: string,
  config: WalletEngineConfig = {},
): Promise<{
  tradesUpserted: number;
  anomaliesFound: number;
  error?: string;
}> {
  if (!walletAddress || walletAddress.length !== 42) {
    return { tradesUpserted: 0, anomaliesFound: 0, error: "Invalid address" };
  }

  try {
    const result = await fetchTradesByWallet(walletAddress, config);

    // TODO: Upsert trades into wallet_trades table
    // TODO: Update wallet_positions
    // TODO: Calculate wallet_analytics (P&L, win rate, Sharpe)
    // TODO: Detect anomalies via analyzeTradesForAnomalies()

    let anomaliesFound = 0;

    // Batch anomaly detection
    if (result.items.length > 0) {
      const anomalies = await analyzeTradesForAnomalies(result.items);
      anomaliesFound = anomalies.length;
      // TODO: Insert anomalies into trade_anomalies table
    }

    return {
      tradesUpserted: result.totalFetched,
      anomaliesFound,
    };
  } catch (error) {
    return {
      tradesUpserted: 0,
      anomaliesFound: 0,
      error: String(error),
    };
  }
}

/**
 * Analisa trades em busca de anomalias
 */
export async function analyzeTradesForAnomalies(
  trades: EngineTrade[],
): Promise<Array<{ walletId: string; conditionId: string; score: number; details: unknown }>> {
  const anomalies: Array<{ walletId: string; conditionId: string; score: number; details: unknown }> = [];

  // Group trades by wallet
  const walletTrades = new Map<string, EngineTrade[]>();
  for (const trade of trades) {
    const proxyWallet = trade.proxy_wallet;
    if (!walletTrades.has(proxyWallet)) {
      walletTrades.set(proxyWallet, []);
    }
    walletTrades.get(proxyWallet)!.push(trade);
  }

  // Analyze each wallet's trades
  for (const [walletAddress, walletTradeList] of walletTrades) {
    if (walletTradeList.length < 2) continue;

    // Calculate metrics for anomaly detection
    const totalVolume = walletTradeList.reduce(
      (sum, t) => sum + (parseFloat(t.size) || 0) * (parseFloat(t.price) || 0),
      0,
    );

    const avgTradeSize = totalVolume / walletTradeList.length;
    const timeWindowMs =
      new Date(walletTradeList[walletTradeList.length - 1]!.timestamp).getTime() -
      new Date(walletTradeList[0]!.timestamp).getTime();
    const tradesPerHour = timeWindowMs > 0 ? (walletTradeList.length / (timeWindowMs / 3600000)) : walletTradeList.length;

    // Calculate anomaly score using the formula from pro-terminal-readers.ts
    const score = calculateAnomalyScore({
      tradeCount: walletTradeList.length,
      uniqueWallets: 1,
      totalVolume,
      avgTradeSize,
      firstTradeAt: walletTradeList[0]!.timestamp,
      lastTradeAt: walletTradeList[walletTradeList.length - 1]!.timestamp,
    });

    // Only report if score is significant
    if (score > 0) {
      anomalies.push({
        walletId: walletAddress,
        conditionId: walletTradeList[0]!.condition_id,
        score,
        details: {
          tradeCount: walletTradeList.length,
          totalVolume,
          tradesPerHour,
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
  config: WarehouseSyncOrchestratorConfig = {},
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
      tradesProcessed: 0,
      anomaliesDetected: 0,
      errors: errors.length > 0 ? errors : ["No active CS2 markets found"],
    };
  }

  // Extrair condition IDs
  const conditionIds = games.map((g) => {
    // The marketId from the catalog IS the condition_id
    return g.marketId;
  });

  // 2. Descobrir carteiras automaticamente
  const { wallets, errors: walletErrors } = await discoverWalletsFromMarkets(
    conditionIds,
    { timeoutMs: cfg.timeoutMs, maxPages: cfg.maxPagesPerWallet },
  );
  errors.push(...walletErrors);

  // 3. Sincronizar trades (em modo "full", processa todas as wallet da watchlist)
  const db = getServiceSupabase();
  let tradesProcessed = 0;
  let anomaliesDetected = 0;

  // Get watched wallets for sync
  if (db && mode === "live") {
    const { data: watchedWallets, error: listError } = await db
      .from("wallet_addresses")
      .select("id, address")
      .eq("is_watched", true)
      .limit(100)
      .throwOnError();

    if (listError) {
      errors.push(`Failed to list watched wallets: ${listError.message}`);
    } else if (watchedWallets) {
      let processedTrades = 0;
      for (const wallet of watchedWallets) {
        const result = await syncWalletTrades(
          wallet.id,
          wallet.address,
          { timeoutMs: cfg.timeoutMs, maxPages: cfg.maxPagesPerWallet },
        );
        processedTrades += result.tradesUpserted;
        anomaliesDetected += result.anomaliesFound;
      }
      tradesProcessed = processedTrades;
    }
  } else if (db) {
    // Full mode - process discovered wallets
    for (const wallet of wallets) {
      const result = await syncWalletTrades(
        wallet.address,
        wallet.address,
        { timeoutMs: cfg.timeoutMs, maxPages: cfg.maxPagesPerWallet },
      );
      tradesProcessed += result.tradesUpserted;
      anomaliesDetected += result.anomaliesFound;

      // Respect rate limits
      if (tradesProcessed >= cfg.maxTradesPerSync) break;
    }
  } else {
    errors.push("Supabase client not available");
  }

  return {
    status: errors.length === 0 ? "success" : tradesProcessed > 0 ? "partial" : "error",
    timestamp,
    marketsProcessed: games.length,
    newWallets: wallets,
    conditionIds,
    tradesProcessed,
    anomaliesDetected,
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