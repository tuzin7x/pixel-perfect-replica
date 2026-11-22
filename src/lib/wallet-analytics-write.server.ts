import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type AnalyticsRow = Database["public"]["Tables"]["wallet_analytics"]["Insert"] & {
  wallet_id: string;
};

/**
 * wallet_analytics não tem UNIQUE(wallet_id) no schema real (migration 0180),
 * então upsert sem conflito criaria uma linha nova a cada sync. Atualiza a linha
 * existente da carteira ou insere a primeira.
 */
export async function saveWalletAnalytics(
  db: SupabaseClient<Database>,
  row: AnalyticsRow,
  signal?: AbortSignal,
): Promise<{ error: { message: string } | null }> {
  let query = db.from("wallet_analytics").select("id").eq("wallet_id", row.wallet_id);
  query =
    row.calculated_for_market == null
      ? query.is("calculated_for_market", null)
      : query.eq("calculated_for_market", row.calculated_for_market);
  let read = query.order("created_at", { ascending: true }).limit(1);
  if (signal) read = read.abortSignal(signal);
  const { data: existing, error: readError } = await read.maybeSingle();
  if (readError) return { error: readError };
  if (existing) {
    const write = db.from("wallet_analytics").update(row).eq("id", existing.id);
    const { error } = await (signal ? write.abortSignal(signal) : write);
    return { error };
  }
  // Defaults in 0180 include P&L = 0. Unknown metrics must start unavailable,
  // while updates above preserve any measurements supplied by another writer.
  const write = db.from("wallet_analytics").insert({
    realized_pnl: null,
    unrealized_pnl: null,
    win_rate: null,
    avg_return: null,
    sharpe_ratio: null,
    max_drawdown: null,
    ...row,
  });
  const { error } = await (signal ? write.abortSignal(signal) : write);
  return { error };
}
