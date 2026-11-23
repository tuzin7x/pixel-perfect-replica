/**
 * Per-market holders of one match (owner 2026-11-23, like the Polymarket "Top Holders" tab): for every market of
 * the match (series, maps, totals, handicap), how much money entered each side, what share of the wallets holds
 * each side and the largest holders. Pure; positions are net shares from the observed fills (buys - sells).
 */
import type { IntegrityInput, Side } from "./match-integrity";

export interface Holder { wallet: string; shares: number; cost: number; avg: number | null }
export interface Entry { wallet: string; usd: number; ts: number; price: number }
export interface MarketSideView { index: 0 | 1; name: string; side: Side | null; buyUsd: number; pctUsd: number | null; holders: number; pctHolders: number | null; top: Holder[];
  /** Largest single entries (one wallet, one transaction) on this side, biggest first (owner 2026-11-23). */
  entries: Entry[] }
export interface MarketView { conditionId: string; label: string; kind: string; mapNumber: number | null; fills: number; sides: [MarketSideView, MarketSideView] }

const ORDER: Record<string, number> = { series: 0, map: 1, handicap: 10, totals: 11, other: 12 };
export const MIN_HOLD_SHARES = 1;

export function marketHolders(input: IntegrityInput, asOf: number, topN = 10): MarketView[] {
  const out: MarketView[] = [];
  for (const m of input.markets) {
    const pos = [new Map<string, { shares: number; cost: number }>(), new Map<string, { shares: number; cost: number }>()];
    const buy = [0, 0];
    const tx = [new Map<string, Entry>(), new Map<string, Entry>()];
    let fills = 0;
    for (const t of input.trades) {
      if (t.conditionId !== m.conditionId || t.ts > asOf || (t.receivedAt ?? t.ts) > asOf) continue;
      const i = t.outcomeIndex === 1 ? 1 : 0;
      const usd = t.size * t.price;
      const p = pos[i]!.get(t.wallet) ?? { shares: 0, cost: 0 };
      if (t.side === "BUY") {
        p.shares += t.size; p.cost += usd; buy[i]! += usd;
        // One order fills against several makers: one entry per wallet per transaction (redemption at 97¢+ excluded).
        if (t.price > 0.03 && t.price < 0.97) {
          const k = `${t.txHash ?? t.id}|${t.wallet}`;
          const e = tx[i]!.get(k) ?? { wallet: t.wallet, usd: 0, ts: t.ts, price: 0 };
          const shares = e.price > 0 ? e.usd / e.price : 0;
          e.usd += usd; e.ts = Math.max(e.ts, t.ts); e.price = e.usd / (shares + t.size);
          tx[i]!.set(k, e);
        }
      }
      else { const f = p.shares > 0 ? Math.min(1, t.size / p.shares) : 1; p.cost -= p.cost * f; p.shares = Math.max(0, p.shares - t.size); }
      pos[i]!.set(t.wallet, p);
      fills++;
    }
    if (!fills) continue;
    const held = pos.map((mp) => [...mp.entries()].filter(([, p]) => p.shares >= MIN_HOLD_SHARES)
      .map(([wallet, p]) => ({ wallet, shares: p.shares, cost: Math.max(0, p.cost), avg: p.shares > 0 && p.cost > 0 ? p.cost / p.shares : null }))
      .sort((a, b) => b.shares - a.shares));
    const totalHolders = held[0]!.length + held[1]!.length, totalUsd = buy[0]! + buy[1]!;
    const side = (i: 0 | 1): MarketSideView => ({
      index: i,
      name: m.outcomeNames?.[i] ?? (m.outcomeSide[i] === "A" ? input.teamA : m.outcomeSide[i] === "B" ? input.teamB : i === 0 ? "Sim" : "Não"),
      side: m.outcomeSide[i] ?? null,
      buyUsd: buy[i]!, pctUsd: totalUsd > 0 ? buy[i]! / totalUsd : null,
      holders: held[i]!.length, pctHolders: totalHolders > 0 ? held[i]!.length / totalHolders : null,
      top: held[i]!.slice(0, topN),
      entries: [...tx[i]!.values()].sort((x, y) => y.usd - x.usd || y.ts - x.ts).slice(0, topN),
    });
    out.push({ conditionId: m.conditionId, label: m.label, kind: m.kind, mapNumber: m.mapNumber ?? null, fills, sides: [side(0), side(1)] });
  }
  return out.sort((a, b) => (ORDER[a.kind] ?? 20) - (ORDER[b.kind] ?? 20) || (a.mapNumber ?? 0) - (b.mapNumber ?? 0));
}
