import {
  analyzeLargeMovements,
  DEFAULT_LARGE_TRADE_USD,
  type LargeWalletTrade,
} from "@/features/terminal/lib/terminal-large-movements";

export const WALLET_MOVEMENT_SCORE_VERSION = "wallet-movement-v2";

type AlertTrade = LargeWalletTrade & { transaction_hash: string; size: number; price: number };
const alertTypes = {
  "large-buy": "large_trade",
  "large-sell": "large_trade",
  "accumulated-entry": "position_change",
  "side-switch": "position_change",
  burst: "timing_suspicion",
} as const;
type AlertKind = keyof typeof alertTypes;

/** Build descriptive alerts only from fills confirmed in the ledger during the current reading. */
export function buildWalletMovementAlerts(
  trades: readonly AlertTrade[],
  asOf: number,
  providerPageTruncated: boolean,
) {
  // Ledger fingerprints can be longer than a display ID. Keep them for durable
  // deduplication, and use short, deterministic IDs during classification.
  // A provider window may repeat the same ledger fill. Counting a duplicate
  // twice can fabricate a burst, exposure threshold, or a side-switch.
  // If the same evidence ID disagrees on material fields, quarantine it.
  const unique = new Map<string, AlertTrade>();
  const conflicted = new Set<string>();
  const fingerprint = (trade: AlertTrade) => JSON.stringify([
    trade.wallet_id, trade.condition_id.toLowerCase(), trade.transaction_hash.toLowerCase(),
    trade.side, trade.outcome_index, trade.size, trade.price, trade.value_usd,
    trade.timestamp, trade.received_at ?? null, trade.created_at ?? null,
  ]);
  for (const trade of trades) {
    if (!trade.id || conflicted.has(trade.id)) continue;
    const previous = unique.get(trade.id);
    if (!previous) unique.set(trade.id, trade);
    else if (fingerprint(previous) !== fingerprint(trade)) {
      unique.delete(trade.id);
      conflicted.add(trade.id);
    }
  }
  const ordered = [...unique.values()].sort((a, b) => a.id.localeCompare(b.id));
  const candidates = ordered.map((trade, index) => ({
    ...trade,
    id: String(index).padStart(5, "0"),
  }));
  const { movements } = analyzeLargeMovements(candidates, DEFAULT_LARGE_TRADE_USD, asOf);
  return movements.flatMap((movement) => {
    const kind = movement.kind as AlertKind;
    const anomalyType = alertTypes[kind];
    if (!anomalyType) return [];
    const evidence = movement.tradeIds
      .map((key) => ordered[Number(key)]!)
      .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
    const transactionHashes = [...new Set(evidence.map((trade) => trade.transaction_hash))].sort();
    // Fills from a single transaction are not evidence of three separate transactions.
    if (kind === "burst" && transactionHashes.length < 3) return [];
    // Independent SELL and BUY transactions are required before calling this a
    // change of side. A single on-chain transaction cannot establish the
    // chronology of separate decisions, regardless of its repeated fills.
    if (kind === "side-switch") {
      const sells = new Set(evidence.filter((t) => t.side === "SELL").map((t) => t.transaction_hash));
      const buys = new Set(evidence.filter((t) => t.side === "BUY").map((t) => t.transaction_hash));
      if (!sells.size || !buys.size || [...sells].some((hash) => buys.has(hash))) return [];
    }
    const referenceUsd = DEFAULT_LARGE_TRADE_USD;
    const score = Math.round((100 * movement.valueUsd) / (movement.valueUsd + referenceUsd));
    return [
      {
        conditionId: movement.conditionId,
        kind,
        anomalyType,
        evidenceKeys: evidence.map((trade) => trade.id),
        score,
        details: {
          scoreVersion: WALLET_MOVEMENT_SCORE_VERSION,
          referenceUsd,
          movementKind: kind,
          movementUsd: movement.valueUsd,
          tradeCount: evidence.length,
          transactionCount: transactionHashes.length,
          totalVolume: evidence.reduce((total, trade) => total + trade.size * trade.price, 0),
          firstTradeAt: evidence[0]!.timestamp,
          lastTradeAt: evidence.at(-1)!.timestamp,
          transactionHashes,
          evidenceScope: "current_provider_window",
          providerPageTruncated,
          overlappingWindowsPossible: true,
        },
      },
    ];
  });
}
