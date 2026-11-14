import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { marketScoreboard, type MarketScoreboard } from "@/lib/engine/market-scoreboard";
import { closePForTeam, closeSourceCounts, type ClosingSource } from "@/lib/engine/market-close";
import { pickedSideProbability } from "@/lib/engine/value-ledger";
import { marketRealityPaper, type MarketRealityPaper } from "@/lib/market-reality-paper";

/** "Bot vs mercado" for members (agents' review 2026-11-09: no screen said
 * that no model beats the market). Aggregates only, read with the service
 * role from admin-only tables (polymarket_odds_ticks, market_kickoff_snapshots,
 * value_bets_paper), identical for every viewer; cached 10 min (per isolate + `shared_cache`).
 * Closing price = `engine/market-close.ts` (last tradeable tick before the real
 * start; the T-30 snapshot only as a labelled fallback), same as /modelos and ML. */
export type MarketReality = MarketScoreboard & {
  /** How many paired picks used each closing source (tick close vs T-30 fallback). */
  closeSources: Record<ClosingSource, number>;
  /** Only entries that count as evidence (live book, market fair recorded, not void): see engine/value-ledger
   * `paperClvSummary`. `gate` is the NET rule (decides); `grossGate` is shown labelled "não decide". */
  paper: MarketRealityPaper;
  checkedAt: string;
};

const OFFICIAL = ["model", "moderate", "consensus", "ml", "ensemble", "lean"];

async function pageAll(q: () => any, max = 20_000) {
  const out: any[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await q().range(from, from + 999);
    if (error) throw new Error("Não foi possível montar o placar contra o mercado.");
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
  throw new Error(`Placar contra o mercado acima do teto de ${max} linhas; nada foi cortado em silêncio.`);
}

export const getMarketReality = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async (): Promise<MarketReality> => {
    // Identical for every member (service-role aggregates): shared by every isolate (performance review round 2).
    const { sharedCached } = await import("@/lib/shared-cache.server");
    return sharedCached("market_reality:v3", { ttlMs: 10 * 60_000, staleMs: 30 * 60_000 }, async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db: any = supabaseAdmin;
    const ops = await pageAll(() => db.from("pregame_opinions")
      .select("id,match_id,team1_id,team2_id,picked_team_id,inputs,outcome,scheduled_at")
      .eq("kind", "recorded_model").in("basis", OFFICIAL).in("outcome", ["won", "lost"]).order("id"));
    const { loadMarketCloses } = await import("@/lib/market-close.server");
    const closes = await loadMarketCloses(db, ops.map((o: any) => o.match_id));
    const rows = [];
    const used = [];
    for (const o of ops) {
      const c = closes.get(o.match_id);
      const botP = pickedSideProbability(o);
      const marketP = closePForTeam(c, o.picked_team_id);
      if (botP === null || marketP === null) continue;
      used.push(c!);
      rows.push({ botP, marketP, won: o.outcome === "won", day: String(o.scheduled_at ?? "").slice(0, 10) });
    }
    const paperRows = await pageAll(() => db.from("value_bets_paper").select("clv,would_bet,outcome,unit_pnl,kelly_stake,entry_source,market_fair,entry_policy,entry_ask,closing_fair,model_p,entry_bid,flag,line_move").order("id"));
    const data: MarketReality = {
      ...marketScoreboard(rows),
      closeSources: closeSourceCounts(used),
      paper: marketRealityPaper(paperRows),
      checkedAt: new Date().toISOString(),
    };
    return data;
    });
  });
