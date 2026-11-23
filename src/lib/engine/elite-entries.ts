/**
 * Smart money (owner 2026-11-23): recent buys big enough to matter, one per wallet per transaction, so the server can
 * check which wallets are elite (proven profit on Polymarket) and record their entries. Pure.
 */
import type { IntegrityInput, Side } from "./match-integrity";

export const ELITE_MIN_USD = 300;
export interface BuyCandidate { key: string; wallet: string; conditionId: string; outcomeIndex: number; usd: number; price: number; ts: number; side: Side | null; market: string }

export function recentBigBuys(input: IntegrityInput, now: number, windowMs = 20 * 60_000, minUsd = ELITE_MIN_USD): BuyCandidate[] {
  const market = new Map(input.markets.map((m) => [m.conditionId, m]));
  const by = new Map<string, BuyCandidate & { shares: number }>();
  for (const t of input.trades) {
    if (t.side !== "BUY" || t.ts < now - windowMs || t.ts > now || !(t.price > 0.03 && t.price < 0.97)) continue;
    const m = market.get(t.conditionId);
    if (!m) continue;
    const key = `${t.txHash ?? t.id}|${t.wallet.toLowerCase()}|${t.conditionId.toLowerCase()}`;
    const c = by.get(key) ?? { key, wallet: t.wallet.toLowerCase(), conditionId: t.conditionId, outcomeIndex: t.outcomeIndex, usd: 0, price: 0, ts: t.ts, shares: 0,
      side: m.outcomeSide[t.outcomeIndex === 1 ? 1 : 0] ?? null, market: m.label };
    c.usd += t.size * t.price; c.shares += t.size; c.ts = Math.max(c.ts, t.ts); c.price = c.usd / c.shares;
    by.set(key, c);
  }
  return [...by.values()].filter((c) => c.usd >= minUsd).map(({ shares: _s, ...c }) => c).sort((a, b) => b.usd - a.usd);
}
