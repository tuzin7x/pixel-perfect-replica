import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type AnalyticsRow = Database["public"]["Tables"]["wallet_analytics"]["Insert"] & { wallet_id: string };

/**
 * wallet_analytics não tem UNIQUE(wallet_id) no schema real (migration 0180),
 * então upsert sem conflito criaria uma linha nova a cada sync. Atualiza a linha
 * existente da carteira ou insere a primeira.
 */
export async function saveWalletAnalytics(
  db: SupabaseClient<Database>,
  row: AnalyticsRow,
): Promise<{ error: { message: string } | null }> {
  const { data: existing, error: readError } = await db
    .from("wallet_analytics")
    .select("id")
    .eq("wallet_id", row.wallet_id)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (readError) return { error: readError };
  if (existing) {
    const { error } = await db.from("wallet_analytics").update(row).eq("id", existing.id);
    return { error };
  }
  const { error } = await db.from("wallet_analytics").insert(row);
  return { error };
}
