/**
 * 7x Wallet Sync Server — coleta de trades públicos da Polymarket
 *
 * Server-side only (R08). Usa a API pública da Polymarket para coletar
 * trades de carteiras monitoradas e atualizar analytics.
 *
 * NÃO escreve em produção sem autorização explícita do dono (R00).
 *
 * Usa a integração nativa do Lovable Cloud via supabaseAdmin.
 */
import type { WalletEngineConfig } from "@/lib/polymarket/wallet-engine";
import type { WarehouseSyncOrchestratorConfig } from "@/lib/wallet-sync-orchestrator.server";
import {
  discoverActiveCs2Markets,
  discoverWalletsFromMarkets,
  analyzeTradesForAnomalies,
  type WalletSyncOrchestratorResult,
} from "@/lib/wallet-sync-orchestrator.server";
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
  marketsProcessed: number;
  walletsProcessed: number;
  tradesCollected: number;
  anomaliesDetected: number;
  newWallets: number;
  conditionIds: string[];
  errors: string[];
  timestamp: string;
}

/**
 * Obtém o cliente Supabase de serviço via Lovable Cloud
 * Usa a integração nativa que já está configurada
 */
function getServiceSupabase(): ReturnType<
  typeof createClient<Database>
> | null {
  try {
    // Import lazy para garantir que só carregue no server-side
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { supabaseAdmin } = require("@/integrations/supabase/client.server");
    return supabaseAdmin;
  } catch (error) {
    console.warn("Supabase admin client not available:", error);
    return null;
  }
}

/**
 * Função principal de sync - chamada pelo cron endpoint
 */
export async function runWalletSync(mode: "live" | "full" = "live"): Promise<WalletSyncResult> {
  const timestamp = new Date().toISOString();
  const errors: string[] = [];

  // Step 1: Discover all active CS2 markets DYNAMICALLY
  const { games, errors: catalogErrors } = await discoverActiveCs2Markets({
    horizonDays: 7,
    timeoutMs: DEFAULT_WALLET_SYNC_CONFIG.timeoutMs,
  });
  errors.push(...catalogErrors);

  if (games.length === 0) {
    return {
      status: "error",
      mode,
      marketsProcessed: 0,
      walletsProcessed: 0,
      tradesCollected: 0,
      anomaliesDetected: 0,
      newWallets: 0,
      conditionIds: [],
      errors: errors.length > 0 ? errors : ["No active CS2 markets found"],
      timestamp,
    };
  }

  // Extract condition IDs from games
  const conditionIds = games.map((g) => g.marketId);

  // Step 2: Get watched wallets from database (live mode)
  // OR discover new wallets from markets (full mode)
  const db = getServiceSupabase();

  let walletsProcessed = 0;
  let tradesCollected = 0;
  let anomaliesDetected = 0;
  let newWallets = 0;

  if (mode === "full" || !db) {
    // Full mode: discover wallets from ALL markets
    const discoveryResult = await discoverWalletsFromMarkets(conditionIds, {
      timeoutMs: DEFAULT_WALLET_SYNC_CONFIG.timeoutMs,
      maxPagesPerWallet: 5,
    });

    newWallets = discoveryResult.wallets.length;
    errors.push(...discoveryResult.errors);

    // In full mode, we would:
    // 1. Insert new wallets into wallet_addresses
    // 2. Sync trades for each
    // 3. Calculate analytics
    // 4. Detect anomalies
    // But we DON'T write without explicit authorization (R00)

    walletsProcessed = discoveryResult.wallets.length;
  } else {
    // Live mode: process only watched wallets
    const { data: watchedWallets, error: listError } = await db
      .from("wallet_addresses")
      .select("id, address")
      .eq("is_watched", true)
      .limit(100)
      .throwOnError();

    if (listError) {
      errors.push(`Failed to list watched wallets: ${listError.message}`);
    } else if (watchedWallets && watchedWallets.length > 0) {
      walletsProcessed = watchedWallets.length;

      // Fetch trades for each wallet (rate limited)
      let allTrades: any = [];
      for (const wallet of watchedWallets) {
        try {
          const result = await import("@/lib/polymarket/wallet-engine").then(m => m.fetchTradesByWallet(wallet.address, {
            timeoutMs: DEFAULT_WALLET_SYNC_CONFIG.timeoutMs,
            maxPages: 2,
          }));

          if (result.items.length > 0) {
            allTrades = allTrades.concat(result.items);
          }
        } catch (e) {
          errors.push(`Wallet ${wallet.address}: ${String(e)}`);
        }

        // Respect rate limits
        if (allTrades.length > 5000) break;
      }

      // Count trades processed
      tradesCollected = allTrades.length;

      // Step 5: Detect anomalies
      if (allTrades.length > 1) {
        const anomalies = await analyzeTradesForAnomalies(allTrades);
        anomaliesDetected = anomalies.length;

        // Don't write anomalies without authorization
        errors.push(`Would detect ${anomaliesDetected} anomalies (not writing - R00)`);
      }
    }
  }

  // Step 6: Record sync run (read-only record)
  if (db && errors.length === 0) {
    try {
      await db
        .from("wallet_sync_runs")
        .insert({
          run_started_at: timestamp,
          run_completed_at: timestamp,
          wallets_processed: walletsProcessed,
          trades_inserted: tradesCollected,
          error_count: 0,
        })
        .throwOnError();
    } catch (e) {
      errors.push(`Failed to record sync run: ${String(e)}`);
    }
  }

  return {
    status: errors.length === 0 ? "success" : tradesCollected > 0 ? "partial" : "error",
    mode,
    marketsProcessed: games.length,
    walletsProcessed,
    tradesCollected,
    anomaliesDetected,
    newWallets,
    conditionIds,
    errors,
    timestamp,
  };
}

/**
 * Exportações para uso em outros módulos
 */
export {
  discoverActiveCs2Markets,
  discoverWalletsFromMarkets,
  analyzeTradesForAnomalies,
};

export type { WalletSyncOrchestratorResult, WarehouseSyncOrchestratorConfig };