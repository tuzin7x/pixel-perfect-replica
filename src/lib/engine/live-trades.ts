/**
 * Live trade feed (owner 2026-11-23): every buy or sell of US$ 20+ in a match, one row per wallet per transaction
 * (one order fills against several makers on-chain; the Polymarket "Activity" tab shows it as one line).
 * Pure: aggregation and the "repeated high buys" flag. Facts only, never a pick.
 */
export const FEED_MIN_USD = 20;
export const FEED_REPEAT_BIG_USD = 150;
export const FEED_REPEAT_BIG_COUNT = 2;

export interface RawFill {
  tx: string; wallet: string; side: "BUY" | "SELL"; token: string; condition: string; outcome: string | null;
  size: number; usd: number; ts: number; matchId: string | null;
}
export interface FeedTrade {
  id: string; tx: string; wallet: string; side: "BUY" | "SELL"; condition: string; outcome: string | null;
  /** Outcome token (a manual bet from the feed buys the same token). */
  token: string;
  size: number; usd: number; price: number; ts: number; matchId: string | null;
  /** This wallet bought US$ 150+ in 2+ transactions of the same match (within the read window). */
  repeatBig: boolean;
}

export function aggregateFills(fills: RawFill[], minUsd = FEED_MIN_USD, limit = 80): FeedTrade[] {
  const by = new Map<string, FeedTrade>();
  for (const f of fills) {
    const id = `${f.tx}|${f.wallet}|${f.side}|${f.token}`;
    const cur = by.get(id);
    if (cur) { cur.size += f.size; cur.usd += f.usd; cur.ts = Math.max(cur.ts, f.ts); }
    else by.set(id, { id, tx: f.tx, wallet: f.wallet, side: f.side, condition: f.condition, outcome: f.outcome, token: f.token, size: f.size, usd: f.usd, price: 0, ts: f.ts, matchId: f.matchId, repeatBig: false });
  }
  const all = [...by.values()];
  const bigBuys = new Map<string, number>();
  for (const t of all) {
    t.price = t.size > 0 ? t.usd / t.size : 0;
    // Buys at 97¢+ or 3¢- are settlement/redemption trades after the result is known, never a signal.
    if (t.side === "BUY" && t.usd >= FEED_REPEAT_BIG_USD && t.price > 0.03 && t.price < 0.97) bigBuys.set(`${t.matchId}|${t.wallet}`, (bigBuys.get(`${t.matchId}|${t.wallet}`) ?? 0) + 1);
  }
  for (const t of all) t.repeatBig = (bigBuys.get(`${t.matchId}|${t.wallet}`) ?? 0) >= FEED_REPEAT_BIG_COUNT;
  return all.filter((t) => t.usd >= minUsd).sort((a, b) => b.ts - a.ts).slice(0, limit);
}
