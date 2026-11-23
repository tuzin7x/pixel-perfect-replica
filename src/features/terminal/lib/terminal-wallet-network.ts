import { conditionKey } from "@/lib/terminal-market-links";

type PublicWallet = { id: string; address: string; alias?: string | null };
export type NetworkTrade = {
  id: string;
  condition_id: string;
  wallet_id: string | null;
  timestamp: string;
  side: string;
  outcome_index: number;
  wallet?: PublicWallet | null;
};
type ObservedTrade = { id: string; at: number };
type MarketActivity = { latest: ObservedTrade; directions: Map<string, ObservedTrade[]> };
type PairEvidence = {
  condition: string;
  first: ObservedTrade;
  second: ObservedTrade;
  proximityMs: number | null;
};

const MAX_NODES = 12;
const PROXIMITY_MS = 60_000;

function closestSameDirection(first: MarketActivity, second: MarketActivity) {
  let closest: Omit<PairEvidence, "condition"> | null = null;
  for (const [direction, a] of first.directions) {
    const b = second.directions.get(direction);
    if (!b) continue;
    let i = 0;
    let j = 0;
    while (i < a.length && j < b.length) {
      const left = a[i]!;
      const right = b[j]!;
      const offset = left.at - right.at;
      const delta = Math.abs(offset);
      if (delta <= PROXIMITY_MS && (closest?.proximityMs == null || delta < closest.proximityMs))
        closest = { first: left, second: right, proximityMs: delta };
      if (offset <= 0) i++;
      else j++;
    }
  }
  return closest;
}

/** Edges represent recorded activity in common markets, without identity or intent inference. */
export function terminalWalletNetwork(trades: readonly NetworkTrade[], asOf: number) {
  const cutoff = Number.isFinite(asOf) ? asOf : -Infinity;
  const seen = new Set<string>();
  const wallets = new Map<
    string,
    { wallet: PublicWallet; count: number; markets: Map<string, MarketActivity> }
  >();
  for (const trade of trades) {
    const at = Date.parse(trade.timestamp);
    const wallet = trade.wallet;
    const condition = conditionKey(trade.condition_id);
    if (
      !trade.id ||
      seen.has(trade.id) ||
      !wallet ||
      wallet.id !== trade.wallet_id ||
      !/^0x[0-9a-f]{40}$/i.test(wallet.address) ||
      !/^0x[0-9a-f]{64}$/.test(condition) ||
      !Number.isFinite(at) ||
      at > cutoff
    )
      continue;
    seen.add(trade.id);
    const address = wallet.address.toLowerCase();
    const profile = wallets.get(address) ?? { wallet, count: 0, markets: new Map() };
    profile.count++;
    const direction = `${trade.outcome_index}:${trade.side}`;
    const observation = { id: trade.id, at };
    const market: MarketActivity = profile.markets.get(condition) ?? {
      latest: observation,
      directions: new Map(),
    };
    if (at > market.latest.at) market.latest = observation;
    if (
      Number.isSafeInteger(trade.outcome_index) &&
      trade.outcome_index >= 0 &&
      (trade.side === "BUY" || trade.side === "SELL")
    ) {
      const list = market.directions.get(direction) ?? [];
      list.push(observation);
      market.directions.set(direction, list);
    }
    profile.markets.set(condition, market);
    wallets.set(address, profile);
  }
  const leaders = [...wallets.entries()]
    .sort(([a, left], [b, right]) => right.count - left.count || a.localeCompare(b))
    .slice(0, MAX_NODES);
  for (const [, profile] of leaders)
    for (const market of profile.markets.values())
      for (const list of market.directions.values()) list.sort((a, b) => a.at - b.at);
  const edges: { from: string; to: string; markets: PairEvidence[] }[] = [];
  for (let i = 0; i < leaders.length; i++)
    for (let j = i + 1; j < leaders.length; j++) {
      const [from, first] = leaders[i]!;
      const [to, second] = leaders[j]!;
      const markets: PairEvidence[] = [];
      for (const [condition, a] of first.markets) {
        const b = second.markets.get(condition);
        if (!b) continue;
        markets.push({
          condition,
          ...(closestSameDirection(a, b) ?? {
            first: a.latest,
            second: b.latest,
            proximityMs: null,
          }),
        });
      }
      if (markets.length) edges.push({ from, to, markets });
    }
  return {
    nodes: leaders.map(([address, profile]) => ({
      ...profile.wallet,
      address,
      count: profile.count,
    })),
    edges,
    walletsObserved: wallets.size,
  };
}
