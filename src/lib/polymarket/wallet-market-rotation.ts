/** Deterministic rotation over the volume-ranked CS2 market catalog.
 * The first markets of the ranked catalog (live or next 24 h, series first) stay in every round and the
 * remaining slots rotate fairly. Ten markets per round (7x NEXT, 2026-11-23; was five): still NOT
 * comprehensive or sub-second observation.
 */
export const WALLET_ROTATION_MS = 5 * 60_000;
export const WALLET_MARKETS_PER_ROUND = 10;
export const WALLET_PINNED_MARKETS = 4;

export function selectRotatingWalletMarkets(
  games: readonly { marketId: string }[],
  now: number,
): string[] {
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const game of games) {
    const id = typeof game.marketId === "string" ? game.marketId.toLowerCase() : "";
    if (!/^0x[0-9a-f]{64}$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  if (ids.length <= WALLET_MARKETS_PER_ROUND) return ids;
  const pinned = ids.slice(0, WALLET_PINNED_MARKETS);
  const tail = ids.slice(WALLET_PINNED_MARKETS);
  const remainingSlots = WALLET_MARKETS_PER_ROUND - WALLET_PINNED_MARKETS;
  const periods = Math.ceil(tail.length / remainingSlots);
  const turn = Math.floor((Number.isFinite(now) ? now : 0) / WALLET_ROTATION_MS);
  const offset = ((turn % periods) + periods) % periods;
  // Wrap around the tail so every round fills all its slots (the last window used to be short).
  const window = Array.from({ length: Math.min(remainingSlots, tail.length) }, (_, i) => tail[(offset * remainingSlots + i) % tail.length]!);
  return [...pinned, ...window];
}
