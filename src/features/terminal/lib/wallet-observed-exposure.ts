/** Only arithmetic on a bounded subset of reported fills.
 * In particular a negative net here does NOT prove a short position:
 * acquisitions, transfers and redemptions outside the window are unknown.
 */
export type WindowFill = {
  id: string;
  wallet_id: string | null;
  condition_id: string;
  outcome_index?: number | null;
  side: string;
  size?: unknown;
  timestamp: string;
};
export type WindowExposure = {
  observedSoldBeforeShares: number | null;
  observedSoldAfterShares: number | null;
  observedBoughtBeforeShares: number | null;
  observedBoughtAfterShares: number | null;
  observedWindowStart: string | null;
};
const MAX_SHARES = 1e12;

export function observedWindowExposure(
  ledger: readonly WindowFill[],
  walletId: string,
  conditionId: string,
  soldIndex: number,
  boughtIndex: number,
  firstSaleAt: number,
  soldShares: number,
  boughtShares: number,
  highlightedTradeIds: ReadonlySet<string>,
): WindowExposure {
  let sold = 0, bought = 0;
  let earliest: number | null = null;
  let ambiguous = !Number.isFinite(firstSaleAt) ||
    ![soldShares, boughtShares].every(v => Number.isFinite(v) && v > 0 && v < MAX_SHARES);
  for (const row of ledger) {
    if (row.wallet_id !== walletId ||
        row.condition_id.toLowerCase() !== conditionId.toLowerCase()) continue;
    const at = Date.parse(row.timestamp);
    if (!Number.isFinite(at)) { ambiguous = true; continue; }
    if (at > firstSaleAt) continue;
    if (at === firstSaleAt) {
      // Without on-chain ordering a different fill in the same second could
      // belong before or after the switch. Never fabricate a prior balance.
      if (!highlightedTradeIds.has(row.id)) ambiguous = true;
      continue;
    }
    const size = typeof row.size === "number" || typeof row.size === "string"
      ? Number(row.size) : NaN;
    if (!Number.isFinite(size) || size <= 0 || size >= MAX_SHARES ||
        !Number.isSafeInteger(row.outcome_index) ||
        (row.side !== "BUY" && row.side !== "SELL")) {
      ambiguous = true;
      continue;
    }
    earliest = earliest == null ? at : Math.min(earliest, at);
    if (row.outcome_index === soldIndex) sold += row.side === "BUY" ? size : -size;
    if (row.outcome_index === boughtIndex) bought += row.side === "BUY" ? size : -size;
  }
  const soldAfter = sold - soldShares;
  const boughtAfter = bought + boughtShares;
  if (![sold, bought, soldAfter, boughtAfter].every(v => Number.isFinite(v) && Math.abs(v) <= MAX_SHARES))
    ambiguous = true;
  return {
    observedSoldBeforeShares: ambiguous ? null : sold,
    observedSoldAfterShares: ambiguous ? null : soldAfter,
    observedBoughtBeforeShares: ambiguous ? null : bought,
    observedBoughtAfterShares: ambiguous ? null : boughtAfter,
    observedWindowStart: ambiguous || earliest == null ? null : new Date(earliest).toISOString(),
  };
}
