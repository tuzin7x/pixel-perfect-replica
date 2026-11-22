import {
  analyzeLargeMovements,
  DEFAULT_LARGE_TRADE_USD,
  type LargeWalletTrade,
} from "./terminal-large-movements";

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
  const ordered = [...trades].sort((a, b) => a.id.localeCompare(b.id));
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
