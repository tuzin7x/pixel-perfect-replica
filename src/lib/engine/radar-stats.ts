/**
 * Radar ranking (owner 2026-11-23): per match, the largest single bet (one wallet, one transaction, US$ 2,000+ is a
 * "big bet") and the herd (how many wallets hold the same side of the series). Pure; facts only, never a pick.
 */
import type { IntegrityInput } from "./match-integrity";
import { matchBettors } from "./match-bettors";

export const BIG_BET_USD = 2_000;

export interface RadarStats {
  maxBet: { usd: number; wallet: string; outcome: string; market: string } | null;
  bigBets: number;
  herd: { side: "A" | "B"; wallets: number; pct: number } | null;
  holders: number;
}

export function radarStats(input: IntegrityInput, asOf: number): RadarStats {
  const market = new Map(input.markets.map((m) => [m.conditionId, m]));
  const bets = new Map<string, { usd: number; wallet: string; cond: string; idx: number }>();
  for (const t of input.trades) {
    if (t.side !== "BUY" || t.ts > asOf || !(t.price > 0.03 && t.price < 0.97)) continue;
    const k = `${t.txHash ?? t.id}|${t.wallet}|${t.conditionId}|${t.outcomeIndex}`;
    const b = bets.get(k) ?? { usd: 0, wallet: t.wallet, cond: t.conditionId, idx: t.outcomeIndex };
    b.usd += t.size * t.price;
    bets.set(k, b);
  }
  let top: { usd: number; wallet: string; cond: string; idx: number } | null = null;
  let bigBets = 0;
  for (const b of bets.values()) { if (b.usd >= BIG_BET_USD) bigBets++; if (!top || b.usd > top.usd) top = b; }
  const name = (cond: string, idx: number) => {
    const m = market.get(cond);
    const side = m?.outcomeSide[idx === 1 ? 1 : 0];
    return m?.outcomeNames?.[idx === 1 ? 1 : 0] ?? (side === "A" ? input.teamA : side === "B" ? input.teamB : "—");
  };
  const { bettors } = matchBettors(input, asOf);
  const a = bettors.filter((b) => b.holding === "A").length, bb = bettors.filter((b) => b.holding === "B").length;
  const holders = a + bb;
  return {
    maxBet: top ? { usd: top.usd, wallet: top.wallet, outcome: name(top.cond, top.idx), market: market.get(top.cond)?.label ?? "" } : null,
    bigBets,
    herd: holders ? { side: a >= bb ? "A" : "B", wallets: Math.max(a, bb), pct: Math.max(a, bb) / holders } : null,
    holders,
  };
}

/** Ranking order: big bets first, then the largest single bet, then the herd size. */
export function radarOrder(x: RadarStats, y: RadarStats): number {
  return y.bigBets - x.bigBets || (y.maxBet?.usd ?? 0) - (x.maxBet?.usd ?? 0) || (y.herd?.wallets ?? 0) - (x.herd?.wallets ?? 0);
}
