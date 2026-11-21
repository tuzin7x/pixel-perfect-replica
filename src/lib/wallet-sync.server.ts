/**
 * 7x Wallet Sync Server — coleta de trades públicos da Polymarket
 *
 * Server-side only (R08). Usa a API pública da Polymarket para coletar
 * trades de carteiras monitoradas e atualizar analytics.
 *
 * NÃO escreve em produção sem autorização explícita do dono (R00).
 */
import type { WalletEngineConfig } from "@/lib/polymarket/wallet-engine";
import {
  discoverWalletsAutomatically,
  type AutoDiscoveryConfig,
} from "@/lib/polymarket/auto-discovery";
import { fetchTradesByWallet, type EngineTrade } from "@/lib/polymarket/wallet-engine";
import { validateStoredWalletAddress } from "@/lib/polymarket/wallet-storage";
import type { Database } from "@/integrations/supabase/types";
import { createClient } from "@supabase/supabase-js";

/**
 * Configuração padrão para wallet sync
 */
const DEFAULT_WALLET_SYNC_CONFIG: WalletEngineConfig = {
  timeoutMs: 30_000,
  maxPages: 10,
  retryAttempts: 3,
  retryBackoffMs: 1_000,
  maxRetryBackoffMs: 30_000,
};

/**
 * Resultado de uma sincronização
 */
export interface WalletSyncResult {
  status: "success" | "partial" | "error";
  mode: "live" | "full";
  walletsProcessed: number;
  tradesCollected: number;
  errors: string[];
  timestamp: string;
}

/**
 * Obtém o cliente Supabase de serviço (service_role)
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
    auth: {
      persistSession: false,
    },
  });
}

/**
 * Sincroniza trades de uma carteira específica
 */
async function syncWalletTrades(
  db: NonNullable<ReturnType<typeof getServiceSupabase>>,
  walletAddress: string,
  config: WalletEngineConfig = {},
): Promise<{ tradesUpserted: number; error?: string }> {
  if (!validateStoredWalletAddress(walletAddress)) {
    return { tradesUpserted: 0, error: `Invalid address: ${walletAddress}` };
  }

  try {
    const result = await fetchTradesByWallet(walletAddress, config);

    // TODO: Upsert trades into wallet_trades table
    // This requires service_role access and proper conflict handling
    // For now, just return the count
    return { tradesUpserted: result.totalFetched };
  } catch (error) {
    return {
      tradesUpserted: 0,
      error: String(error),
    };
  }
}

/**
 * Atualiza analytics de uma carteira
 */
async function updateWalletAnalytics(
  db: NonNullable<ReturnType<typeof getServiceSupabase>>,
  walletId: string,
  trades: EngineTrade[],
): Promise<void> {
  // TODO: Calculate P&L, win rate, Sharpe ratio
  // and upsert into wallet_analytics table
}

/**
 * Detecta anomalias em trades de uma carteira
 */
async function detectAnomalies(
  db: NonNullable<ReturnType<typeof getServiceSupabase>>,
  walletId: string,
  matchId: string | undefined,
  conditionId: string | undefined,
  trades: EngineTrade[],
): Promise<number> {
  // TODO: Analyze trades for anomalies and insert into trade_anomalies
  return 0;
}

/**
 * Função principal de sync - chamada pelo cron endpoint
 */
export async function runWalletSync(mode: "live" | "full" = "live"): Promise<WalletSyncResult> {
  const errors: string[] = [];
  let walletsProcessed = 0;
  let tradesCollected = 0;

  // In production, this would:
  // 1. Get watched wallets from wallet_addresses (is_watched = true)
  // 2. Fetch trades for each wallet
  // 3. Calculate and update analytics
  // 4. Detect anomalies
  // 5. Update wallet_activity_timeline
  // 6. Record sync run in wallet_sync_runs

  if (mode === "full") {
    // Full sync: discover all wallets from CS2 markets
    // TODO: Add condition IDs from active CS2 matches
    const autoDiscoveryResult = await discoverWalletsAutomatically({
      conditionIds: [], // TODO: Populate from active CS2 matches
      minTrades: 1,
      autoPromoteToWatchlist: false,
    });

    if (autoDiscoveryResult.summary.errors.length > 0) {
      errors.push(...autoDiscoveryResult.summary.errors);
    }

    // Process discovered wallets
    for (const wallet of autoDiscoveryResult.newWallets) {
      // TODO: Insert into wallet_addresses with source: "automatic"
    }

    walletsProcessed =
      autoDiscoveryResult.summary.totalWalletsFound +
      autoDiscoveryResult.promotedToWatchlist.length;
  } else {
    // Live sync: process only watched wallets
    const db = getServiceSupabase();
    if (db) {
      // Get watched wallets
      const { data: watchedWallets, error: listError } = await db
        .from("wallet_addresses")
        .select("id, address")
        .eq("is_watched", true)
        .limit(50); // Rate limit per sync

      if (listError) {
        errors.push(`Failed to list watched wallets: ${listError.message}`);
      } else if (watchedWallets) {
        for (const wallet of watchedWallets) {
          const result = await syncWalletTrades(db, wallet.address, {
            ...DEFAULT_WALLET_SYNC_CONFIG,
            maxPages: 2,
          });

          if (result.tradesUpserted > 0) {
            tradesCollected += result.tradesUpserted;
          }
          if (result.error) {
            errors.push(
              `Wallet ${wallet.address}: ${result.error}`,
            );
          }
        }
      }
    } else {
      errors.push("Supabase client not available");
    }
  }

  // Record sync run
  const db = getServiceSupabase();
  if (db && errors.length === 0) {
    await db
      .from("wallet_sync_runs")
      .insert({
        run_started_at: new Date().toISOString(),
        run_completed_at: new Date().toISOString(),
        wallets_processed: walletsProcessed,
        trades_inserted: tradesCollected,
        error_count: 0,
      })
      .throwOnError();
  }

  return {
    status: errors.length === 0 ? "success" : tradesCollected > 0 ? "partial" : "error",
    mode,
    walletsProcessed,
    tradesCollected,
    errors,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Para uso em testes ou integração manual
 */
export async function discoverAndSyncWallets(
  conditionIds: string[],
  config?: WalletEngineConfig,
): Promise<{
  wallets: number;
  trades: number;
  errors: string[];
}> {
  if (conditionIds.length === 0) {
    return { wallets: 0, trades: 0, errors: ["No condition IDs provided"] };
  }

  const discovery = await discoverWalletsFromMarkets(
    conditionIds,
    config,
  );

  return {
    wallets: discovery.totalTradesFetched,
    trades: discovery.totalTradesFetched,
    errors: [],
  };
}

// Helper function (renamed to avoid conflict with wallet-engine export)
async function discoverWalletsFromMarkets(
  conditionIds: string[],
  config?: WalletEngineConfig,
): Promise<{
  markets: { wallets: { address: string; tradeCount: number }[] }[];
  allWallets: { address: string; tradeCount: number }[];
  totalTradesFetched: number;
}> {
  const { discoverWalletsFromMarkets } = await import("@/lib/polymarket/wallet-engine");
  return discoverWalletsFromMarkets(conditionIds, config);
}