import { analyzeLargeMovements, DEFAULT_LARGE_TRADE_USD, type LargeWalletTrade } from "./terminal-large-movements";

/** A confirmed buy or sale in the persisted ledger. The ledger can be incomplete:
 * this detector describes an observed sequence, never a fully closed position,
 * profitable trade, insider activity, or proof of coordination.
 */
export type RecordedSwitchTrade = LargeWalletTrade & { transaction_hash: string };
export type RecordedCrossPageSwitch = {
  walletId: string;
  conditionId: string;
  soldOutcomeIndex: number;
  boughtOutcomeIndex: number;
  soldOutcome: string | null;
  boughtOutcome: string | null;
  soldUsd: number;
  boughtUsd: number;
  /** Changes in OBSERVED traded shares, not a verified inventory snapshot. */
  soldShares: number;
  boughtShares: number;
  soldWeightedPrice: number;
  boughtWeightedPrice: number;
  /** Net shares from *this bounded ledger* before/after the highlighted fills.
   * Never an attested starting inventory, complete position or hedge classification.
   */
  observedSoldBeforeShares: number | null;
  observedSoldAfterShares: number | null;
  observedBoughtBeforeShares: number | null;
  observedBoughtAfterShares: number | null;
  observedWindowStart: string | null;
  observedUsd: number;
  soldAt: string;
  boughtAt: string;
  intervalSeconds: number;
  tradeIds: string[];
  transactionHashes: string[];
  pageEvidenceIds: string[];
};
const MAX_INPUT_ROWS = 1000;
// The bounded ledger already caps inputs at 1,000 rows. A market can contain
// more than 60 distinct wallets even in a normal round; that must not block
// processing or create a false shortage of evidence.
const MAX_PAIRS = MAX_INPUT_ROWS;
const MAX_USD = Number.MAX_SAFE_INTEGER / 100;

export function findRecordedCrossPageSwitches(
  ledger: readonly RecordedSwitchTrade[],
  currentPageIds: ReadonlySet<string>,
  activePageIds: ReadonlySet<string>,
  asOf: number,
): RecordedCrossPageSwitch[] {
  if (ledger.length > MAX_INPUT_ROWS || !Number.isFinite(asOf))
    throw new RangeError("cross_page_history_incomplete");
  // Replays also need classification: the alert insert is deterministic/idempotent.
  if (!ledger.length || !activePageIds.size) return [];
  const rowsById = new Map<string, RecordedSwitchTrade>();
  const pairs = new Set<string>();
  for (const row of ledger) {
    if (!row.id || rowsById.has(row.id)) throw new RangeError("cross_page_ambiguous_trade_id");
    rowsById.set(row.id, row);
    pairs.add(JSON.stringify([row.wallet_id, row.condition_id.toLowerCase()]));
    if (pairs.size > MAX_PAIRS) throw new RangeError("cross_page_scope_exceeded");
  }
  const events = analyzeLargeMovements(ledger, DEFAULT_LARGE_TRADE_USD, asOf).movements;
  const result: RecordedCrossPageSwitch[] = [];
  for (const movement of events) {
    if (movement.kind !== "side-switch" || movement.walletIds.length !== 1 ||
        !movement.tradeIds.some(id => activePageIds.has(id)) ||
        // The ordinary page classifier already handles wholly same-page events.
        !movement.tradeIds.some(id => !currentPageIds.has(id))) continue;
    const evidence = movement.tradeIds.map(id => rowsById.get(id)).filter(
      (row): row is RecordedSwitchTrade => !!row,
    );
    if (evidence.length !== movement.tradeIds.length) continue;
    const sells = evidence.filter(row => row.side === "SELL");
    const buys = evidence.filter(row => row.side === "BUY");
    if (!sells.length || !buys.length) continue;
    const soldIndex = sells[0]?.outcome_index;
    const boughtIndex = buys[0]?.outcome_index;
    if (!Number.isSafeInteger(soldIndex) || !Number.isSafeInteger(boughtIndex) ||
        soldIndex === boughtIndex || soldIndex! < 0 || boughtIndex! < 0 ||
        sells.some(row => row.outcome_index !== soldIndex) ||
        buys.some(row => row.outcome_index !== boughtIndex)) continue;
    const soldTimes = sells.map(row => Date.parse(row.timestamp));
    const boughtTimes = buys.map(row => Date.parse(row.timestamp));
    const soldAt = Math.max(...soldTimes);
    const boughtAt = Math.min(...boughtTimes);
    const interval = boughtAt - soldAt;
    if (!Number.isFinite(interval) || interval <= 0 || interval > 5 * 60_000) continue;
    const notional = (rows: readonly RecordedSwitchTrade[]) => rows.reduce((sum, row) => {
      const size = Number(row.size), price = Number(row.price);
      if (!Number.isFinite(size) || !Number.isFinite(price) ||
          size <= 0 || price <= 0 || price >= 1) return NaN;
      return sum + size * price;
    }, 0);
    const soldUsd = notional(sells), boughtUsd = notional(buys);
    if (![soldUsd, boughtUsd].every(value => Number.isFinite(value) && value > 0 && value <= MAX_USD))
      continue;
    const soldShares = sells.reduce((sum, row) => sum + Number(row.size), 0);
    const boughtShares = buys.reduce((sum, row) => sum + Number(row.size), 0);
    const soldWeightedPrice = soldUsd / soldShares;
    const boughtWeightedPrice = boughtUsd / boughtShares;
    if (![soldShares, boughtShares, soldWeightedPrice, boughtWeightedPrice].every(Number.isFinite) ||
        soldShares <= 0 || boughtShares <= 0 ||
        soldWeightedPrice <= 0 || soldWeightedPrice >= 1 ||
        boughtWeightedPrice <= 0 || boughtWeightedPrice >= 1) continue;

    // Reconstruct a strictly earlier *recorded-window* baseline. The window
    // can begin after the true acquisition, transfers and redemptions are not
    // included, and timestamps do not always establish within-second order.
    const firstSaleAt = Math.min(...soldTimes);
    let observedWindowStart: number | null = null;
    const priorNet = (outcome: number): number | null => {
      let net = 0;
      for (const row of ledger) {
        if (row.wallet_id !== movement.walletIds[0] ||
            row.condition_id.toLowerCase() !== movement.conditionId) continue;
        const at = Date.parse(row.timestamp);
        if (!Number.isFinite(at) || at > firstSaleAt) continue;
        const size = Number(row.size);
        if (!Number.isFinite(size) || size <= 0 ||
            !Number.isSafeInteger(row.outcome_index) ||
            (row.side !== "BUY" && row.side !== "SELL")) return null;
        if (at === firstSaleAt) {
          // This trade might precede/follow the sale in the same second.
          if (!movement.tradeIds.includes(row.id)) return null;
          continue;
        }
        observedWindowStart = observedWindowStart == null ? at : Math.min(observedWindowStart, at);
        if (row.outcome_index === outcome) net += (row.side === "BUY" ? size : -size);
      }
      return Number.isSafeInteger(net) || (Number.isFinite(net) && Math.abs(net) < 1e12)
        ? net : null;
    };
    const observedSoldBeforeShares = priorNet(soldIndex!);
    const observedBoughtBeforeShares = priorNet(boughtIndex!);
    const observedSoldAfterShares = observedSoldBeforeShares == null ? null : observedSoldBeforeShares - soldShares;
    const observedBoughtAfterShares = observedBoughtBeforeShares == null ? null : observedBoughtBeforeShares + boughtShares;
    if ([observedSoldAfterShares, observedBoughtAfterShares].some(v => v != null && !Number.isFinite(v))) continue;
    result.push({
      walletId: movement.walletIds[0]!,
      conditionId: movement.conditionId,
      soldOutcomeIndex: soldIndex!,
      boughtOutcomeIndex: boughtIndex!,
      soldOutcome: sells.every(row => row.outcome === sells[0]?.outcome) && typeof sells[0]?.outcome === "string"
        ? sells[0]!.outcome! : null,
      boughtOutcome: buys.every(row => row.outcome === buys[0]?.outcome) && typeof buys[0]?.outcome === "string"
        ? buys[0]!.outcome! : null,
      soldUsd, boughtUsd,
      soldShares, boughtShares, soldWeightedPrice, boughtWeightedPrice,
      observedSoldBeforeShares, observedSoldAfterShares,
      observedBoughtBeforeShares, observedBoughtAfterShares,
      observedWindowStart: observedWindowStart == null ? null : new Date(observedWindowStart).toISOString(),
      observedUsd: movement.valueUsd,
      soldAt: new Date(soldAt).toISOString(),
      boughtAt: new Date(boughtAt).toISOString(),
      intervalSeconds: interval / 1000,
      tradeIds: movement.tradeIds,
      transactionHashes: [...new Set(evidence.map(row => row.transaction_hash))].sort(),
      pageEvidenceIds: movement.tradeIds.filter(id => activePageIds.has(id)),
    });
  }
  return result;
}
