/**
 * Live trade feed (owner 2026-11-23): one row per wallet per transaction (one order fills against several makers
 * on-chain; the Polymarket "Activity" tab shows it as one line). Since 2026-11-25 (owner) only movements of US$ 100+
 * are tracked and each row carries the wallet's position in that outcome before and after it (replacing the old
 * "compras altas repetidas" flag). Pure. Facts only, never a pick.
 */
export const TRACK_MIN_USD = 100;
export const FEED_MIN_USD = TRACK_MIN_USD;

export interface RawFill {
  tx: string; wallet: string; side: "BUY" | "SELL"; token: string; condition: string; outcome: string | null;
  size: number; usd: number; ts: number; matchId: string | null;
}
export interface FeedTrade {
  id: string; tx: string; wallet: string; side: "BUY" | "SELL"; condition: string; outcome: string | null;
  /** Outcome token (a manual bet from the feed buys the same token). */
  token: string;
  size: number; usd: number; price: number; ts: number; matchId: string | null;
  /** Money the wallet had in this outcome of this market before this movement (buys minus sells, never below 0). */
  prevUsd: number | null;
  /** Money in this outcome after it (prev + buy, or prev - sell). */
  totalUsd: number | null;
}

function byTransaction(fills: RawFill[]): FeedTrade[] {
  const by = new Map<string, FeedTrade>();
  for (const f of fills) {
    const id = `${f.tx}|${f.wallet}|${f.side}|${f.token}`;
    const cur = by.get(id);
    if (cur) { cur.size += f.size; cur.usd += f.usd; cur.ts = Math.max(cur.ts, f.ts); }
    else by.set(id, { id, tx: f.tx, wallet: f.wallet, side: f.side, condition: f.condition, outcome: f.outcome, token: f.token, size: f.size, usd: f.usd, price: 0, ts: f.ts, matchId: f.matchId, prevUsd: null, totalUsd: null });
  }
  const all = [...by.values()];
  for (const t of all) t.price = t.size > 0 ? t.usd / t.size : 0;
  return all;
}

/**
 * Position of each movement (pure): walks every movement of the same wallet and outcome token in time order, any
 * size (a small earlier buy still counts in "anterior"), and stamps prev/total on each. `history` must hold the
 * wallet's whole history in those markets for the numbers to be complete.
 */
export function stampPositions(trades: FeedTrade[], history: FeedTrade[]): void {
  const chain = new Map<string, FeedTrade[]>();
  for (const t of history) { const k = `${t.wallet}|${t.token}`; const l = chain.get(k) ?? []; l.push(t); chain.set(k, l); }
  const at = new Map<string, { prev: number; total: number }>();
  for (const l of chain.values()) {
    l.sort((a, b) => a.ts - b.ts || (a.side === b.side ? 0 : a.side === "BUY" ? -1 : 1));
    let held = 0;
    for (const t of l) {
      const prev = held;
      held = t.side === "BUY" ? held + t.usd : Math.max(0, held - t.usd);
      at.set(t.id, { prev, total: held });
    }
  }
  for (const t of trades) { const p = at.get(t.id); t.prevUsd = p ? p.prev : null; t.totalUsd = p ? p.total : null; }
}

/** Stamp positions from raw fills (any size): the wallet's older history read apart from the shown window. */
export function stampFromFills(trades: FeedTrade[], history: RawFill[]): void {
  stampPositions(trades, byTransaction(history));
}

/** Movements of US$ 100+ (newest first, up to `limit`), each with its position before and after. */
export function aggregateFills(fills: RawFill[], minUsd = FEED_MIN_USD, limit = 80, history: RawFill[] = fills): FeedTrade[] {
  const all = byTransaction(fills);
  const shown = all.filter((t) => t.usd >= minUsd).sort((a, b) => b.ts - a.ts).slice(0, limit);
  stampPositions(shown, history === fills ? all : byTransaction(history));
  return shown;
}
