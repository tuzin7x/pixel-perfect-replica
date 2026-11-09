/**
 * Polymarket odds time series (`polymarket_odds_ticks`, migrations 0034/0056):
 * fixtures kicking off in the next 48h get a tick every ~20 min, every ~5 min
 * in the last hour. Evaluation only (closing-line value); no model reads it.
 */
import type { LocalFixture, QuoteResult } from "./polymarket/market-data";

type Db = any;
export const TICK_HORIZON_MS = 48 * 3600_000;
const COLS = "id,status,scheduled_at,format,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)";
const price = (x: number | null | undefined) => (typeof x === "number" && Number.isFinite(x) && x > 0 && x < 1 ? x : null);

/** Pure: how long to wait between ticks for a fixture kicking off at `kick`. */
export function tickInterval(kick: number, now: number): number {
  return kick - now <= 3600_000 ? 5 * 60_000 : 20 * 60_000;
}

/** Pure: quote -> tick row (open book, observed before kickoff), else null. */
export function tickDraft(m: { id: string; team1_id: string; team2_id: string; scheduled_at: string }, q: QuoteResult) {
  if (q.matchId !== m.id || q.status !== "open" || !q.team1 || !q.team2 || q.resolved) return null;
  if (!(Date.parse(q.capturedAt) < Date.parse(m.scheduled_at))) return null;
  return { match_id: m.id, market_id: q.marketId, observed_at: q.capturedAt, scheduled_at: m.scheduled_at,
    team1_id: m.team1_id, team2_id: m.team2_id, team1_ask: price(q.team1.ask), team1_bid: price(q.team1.bid),
    team2_ask: price(q.team2.ask), team2_bid: price(q.team2.bid), tradeable: q.tradeable, liquidity: q.liquidity,
    // Book depth (migration 0056): shares at the best ask and accumulated up to ask + 1 c / + 2 c.
    team1_ask_size: shares(q.team1.askSize), team2_ask_size: shares(q.team2.askSize),
    team1_depth_1c: shares(q.team1.depth1c), team2_depth_1c: shares(q.team2.depth1c),
    team1_depth_2c: shares(q.team1.depth2c), team2_depth_2c: shares(q.team2.depth2c),
    source: "polymarket", source_url: q.marketUrl ?? null };
}
const shares = (x: number | null | undefined) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : null);

export async function recordOddsTicks(db: Db, now = Date.now()): Promise<{ recorded: number; due: number }> {
  const { data: fixtures, error } = await db.from("matches").select(COLS)
    .eq("status", "upcoming").not("team1_id", "is", null).not("team2_id", "is", null)
    .gt("scheduled_at", new Date(now + 60_000).toISOString())
    .lte("scheduled_at", new Date(now + TICK_HORIZON_MS).toISOString())
    .order("scheduled_at", { ascending: true }).limit(200);
  if (error) throw error;
  const valid = (fixtures ?? []).filter((m: any) => m.team1?.name && m.team2?.name);
  if (!valid.length) return { recorded: 0, due: 0 };
  const { data: last, error: lErr } = await db.from("polymarket_odds_ticks").select("match_id,observed_at")
    .in("match_id", valid.map((m: any) => m.id)).gte("observed_at", new Date(now - 3600_000).toISOString());
  if (lErr) throw lErr;
  const latest = new Map<string, number>();
  for (const r of last ?? []) latest.set(r.match_id, Math.max(latest.get(r.match_id) ?? 0, Date.parse(r.observed_at)));
  const due = valid.filter((m: any) => now - (latest.get(m.id) ?? 0) >= tickInterval(Date.parse(m.scheduled_at), now) - 30_000).slice(0, 60);
  if (!due.length) return { recorded: 0, due: 0 };
  const { getPolymarketQuotesForFixtures } = await import("./polymarket/market-data.server");
  const { quotes } = await getPolymarketQuotesForFixtures(due.map((m: any): LocalFixture => ({ id: m.id, team1Name: m.team1.name, team2Name: m.team2.name,
    scheduledAt: m.scheduled_at, format: String(m.format ?? "").toUpperCase(), status: "upcoming" })));
  const rows = due.flatMap((m: any) => { const q = quotes[m.id]; const d = q ? tickDraft(m, q) : null; return d ? [d] : []; });
  if (!rows.length) return { recorded: 0, due: due.length };
  const { error: insErr } = await db.from("polymarket_odds_ticks").insert(rows);
  if (insErr) throw insErr;
  return { recorded: rows.length, due: due.length };
}
