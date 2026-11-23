/**
 * Wallet Network (7x NEXT seção 13): links between addresses grounded ONLY in observed behaviour — markets
 * traded in common and fills on the same side within a short window. It never infers identity, ownership or
 * collusion: two wallets that often buy the same side minutes apart may simply follow the same news.
 */
export interface NetFill { wallet: string; conditionId: string; outcomeIndex: number; side: "BUY" | "SELL"; usd: number; ts: number }
export interface WalletLink {
  wallet: string;
  sharedMarkets: number;
  /** Fills of the other wallet on the same outcome direction within `windowMs` of one of ours. */
  coTimed: number;
  /** Share of shared markets where both ended up net on the same outcome. */
  sameSideShare: number | null;
  usd: number;
  strength: number;
}

/** Direction of a fill on a binary market: buying outcome i == selling the other outcome. */
const dir = (f: NetFill) => (f.side === "BUY" ? f.outcomeIndex : 1 - f.outcomeIndex);

export function walletLinks(target: string, fills: NetFill[], windowMs = 2 * 60_000, minShared = 2): WalletLink[] {
  const t = target.toLowerCase();
  const mine = fills.filter((f) => f.wallet.toLowerCase() === t);
  const myMarkets = new Map<string, number>(); // condition -> net direction (0/1) by money
  const netBy = (xs: NetFill[]) => {
    const m = new Map<string, number>();
    for (const f of xs) m.set(f.conditionId, (m.get(f.conditionId) ?? 0) + (dir(f) === 0 ? f.usd : -f.usd));
    return m;
  };
  for (const [c, v] of netBy(mine)) myMarkets.set(c, v >= 0 ? 0 : 1);
  const others = new Map<string, NetFill[]>();
  for (const f of fills) {
    if (f.wallet.toLowerCase() === t || !myMarkets.has(f.conditionId)) continue;
    others.set(f.wallet, [...(others.get(f.wallet) ?? []), f]);
  }
  const out: WalletLink[] = [];
  for (const [w, xs] of others) {
    const net = netBy(xs);
    const shared = [...net.keys()].filter((c) => myMarkets.has(c));
    if (shared.length < minShared) continue;
    let same = 0;
    for (const c of shared) if (((net.get(c) ?? 0) >= 0 ? 0 : 1) === myMarkets.get(c)) same++;
    let coTimed = 0;
    for (const f of xs) if (mine.some((g) => g.conditionId === f.conditionId && dir(g) === dir(f) && Math.abs(g.ts - f.ts) <= windowMs)) coTimed++;
    const sameSideShare = shared.length ? same / shared.length : null;
    const usd = xs.reduce((s, f) => s + f.usd, 0);
    // Simple, explainable score: shared markets, agreement and co-timing; no hidden weights.
    const strength = Math.min(1, shared.length / 10) * 0.4 + (sameSideShare ?? 0) * 0.3 + Math.min(1, coTimed / 10) * 0.3;
    out.push({ wallet: w, sharedMarkets: shared.length, coTimed, sameSideShare, usd, strength });
  }
  return out.sort((a, b) => b.strength - a.strength || b.sharedMarkets - a.sharedMarkets).slice(0, 10);
}
