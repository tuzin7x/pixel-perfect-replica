/**
 * Reads for the Pro Terminal V2
 * Wallet tracking, anomaly radar, and market flow data
 */
import type { Database } from "@/integrations/supabase/types";
import type { SupabaseClient } from "@supabase/supabase-js";

export type Db = SupabaseClient<Database>;

export type WalletAddressRow = Database["public"]["Tables"]["wallet_addresses"]["Row"];
export type WalletTradeRow = Database["public"]["Tables"]["wallet_trades"]["Row"];
export type WalletPositionRow = Database["public"]["Tables"]["wallet_positions"]["Row"];
export type WalletAnalyticsRow = Database["public"]["Tables"]["wallet_analytics"]["Row"];
export type TradeAnomalyRow = Database["public"]["Tables"]["trade_anomalies"]["Row"];
export type MatchAnomalyScoreRow = Database["public"]["Tables"]["match_anomaly_scores"]["Row"];

export const WALLET_ADDRESS_SELECT = "*";
export const WALLET_TRADES_SELECT = "*";
export const WALLET_ANALYTICS_SELECT = "*";

/**
 * Lista de carteiras monitoradas com analytics
 */
export async function readWatchedWallets(db: Db, signal?: AbortSignal) {
  let q = db
    .from("wallet_addresses")
    .select(`
      *,
      analytics:wallet_analytics(
        total_trades,
        total_buys,
        total_sells,
        total_buy_volume,
        total_sell_volume,
        realized_pnl,
        win_rate,
        sharpe_ratio,
        last_calculated_at
      )
    `)
    .eq("is_watched", true)
    .order("last_activity_at", { ascending: false })
    .limit(100);

  if (signal) q = q.abortSignal(signal);
  const { data, error } = await q;
  if (error) throw error;
  return data ?? [];
}

/**
 * Uma carteira específica com trades e posicoes
 */
export async function readWalletDetail(db: Db, address: string, signal?: AbortSignal) {
  const [addressRow, trades, positions] = await Promise.all([
    db.from("wallet_addresses").select("*").eq("address", address).maybeSingle(),
    db.from("wallet_trades").select("*").eq("wallet_id", [addressRow?.id]).order("timestamp", { ascending: false }).limit(100),
    db.from("wallet_positions").select("*").eq("wallet_id", [addressRow?.id]).eq("position_status", "open")
  ]);

  return {
    wallet: addressRow,
    trades: trades ?? [],
    openPositions: positions ?? []
  };
}

/**
 * Análise de anomalias para um match
 */
export async function readMatchAnomalies(db: Db, matchId: string, signal?: AbortSignal) {
  let q = db
    .from("trade_anomalies")
    .select(`
      *,
      wallet:wallet_addresses(address, alias, source, last_activity_at, analytics:wallet_analytics(win_rate, realized_pnl)
    `)
    .eq("match_id", matchId)
    .eq("resolved", false)
    .order("score", { ascending: false });

  if (signal) q = q.abortSignal(signal);
  const { data, error } = await q;
  if (error) throw error;
  return data ?? [];
}

/**
 * Ranking de anomalias de matches
 */
export async function readAnomalyRanking(db: Db, limit = 20, signal?: AbortSignal) {
  let q = db
    .from("match_anomaly_scores")
    .select(`
      score,
      anomaly_types,
      trade_count,
      wallet_count,
      data_quality,
      created_at
    `)
    .order("score", { ascending: false })
    .limit(limit);

  if (signal) q = q.abortSignal(signal);
  const { data, error } = await q;
  if (error) throw error;
  return data ?? [];
}