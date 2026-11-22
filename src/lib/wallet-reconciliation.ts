/**
 * Pure, read-only FIFO reconciliation of reported wallet fills (fifo-v1).
 * Completeness, opening/final inventory and normalized fees are caller-supplied
 * attestations backed by stored evidence, never inferred from a paginated ledger.
 * Raw `fee` strings have no verified currency/unit and are deliberately ignored.
 * Final market payouts can mark remaining shares; only actual redemptions dispose
 * of them. This module never settles sporting picks or writes financial records.
 */

export type WalletDecimal = string | number;
export type WalletEvidence = {
  verified: true;
  sourceId: string;
  sourceUrl: string;
  observedAt: string;
};
export type WalletVerifiedFee = { amountUsd: WalletDecimal; evidence: WalletEvidence };

/** Structurally accepts rows from wallet_trades; only feeUsd has normalized units. */
export type WalletReconciliationTrade = {
  id?: string;
  wallet_id: string | null;
  condition_id: string;
  token_id: string | null;
  outcome_index: number;
  outcome: string;
  side: string;
  size: WalletDecimal;
  price: WalletDecimal;
  timestamp: string;
  transaction_hash: string;
  block_number?: number | null;
  log_index?: number | null;
  fee?: string | null;
  feeUsd?: WalletVerifiedFee | null;
};

export type WalletTokenIdentity = {
  conditionId: string;
  tokenId: string;
  outcomeIndex: number;
  outcome?: string;
};
export type WalletReconciliationCoverage = {
  walletId: string;
  from: string;
  through: string;
  tradesComplete: boolean;
  /** Includes transfers, splits, merges and redemptions. Unsupported events make this false. */
  inventoryEventsComplete: boolean;
  evidence: WalletEvidence;
};
export type WalletOpeningInventory = {
  walletId: string;
  at: string;
  complete: boolean;
  positions: readonly (WalletTokenIdentity & {
    quantity: WalletDecimal;
    costBasisUsd: WalletDecimal;
    acquisitionFeesUsd?: WalletVerifiedFee | null;
  })[];
  evidence: WalletEvidence;
};
export type WalletFinalInventory = {
  walletId: string;
  at: string;
  complete: boolean;
  /** Missing tokens mean zero only for an explicitly complete snapshot. */
  positions: readonly (WalletTokenIdentity & { quantity: WalletDecimal })[];
  evidence: WalletEvidence;
};
export type WalletRedemption = WalletTokenIdentity & {
  walletId: string;
  id: string;
  quantity: WalletDecimal;
  /** Observed collateral received, including a verified zero; never an inferred prize. */
  payoutUsd: WalletDecimal;
  at: string;
  blockNumber?: number | null;
  logIndex?: number | null;
  feeUsd?: WalletVerifiedFee | null;
  evidence: WalletEvidence;
};
export type WalletReconciliationMark = WalletTokenIdentity & {
  price: WalletDecimal;
  at: string;
  kind?: "market" | "final_payout";
  evidence: WalletEvidence;
};

export type WalletReconciliationInput = {
  walletId: string;
  trades: readonly WalletReconciliationTrade[];
  asOf: string;
  coverage?: WalletReconciliationCoverage;
  openingInventory?: WalletOpeningInventory;
  finalInventory?: WalletFinalInventory;
  redemptions?: readonly WalletRedemption[];
  marks?: readonly WalletReconciliationMark[];
  maxMarkAgeMs?: number;
};
export type WalletReconciliationPosition = {
  conditionId: string;
  tokenId: string | null;
  outcomeIndex: number;
  outcome: string;
  /** Sum of stored BUY minus SELL sizes, not an attestation of actual holdings. */
  observedNetShares: number | null;
  observedTimeline: WalletObservedStep[];
  quantity: number | null;
  grossCostBasisUsd: number | null;
  realizedPnlGrossUsd: number | null;
  realizedPnlNetUsd: number | null;
  /** Marked value minus remaining gross acquisition cost; future execution fees excluded. */
  unrealizedPnlGrossUsd: number | null;
  status: "open" | "closed" | "unreconciled";
  reasons: string[];
  firstTradeAt: string | null;
  lastEventAt: string | null;
};
export type WalletObservedStep = {
  at: string;
  tradeCount: number;
  buyShares: number | null;
  sellShares: number | null;
  buyUsd: number | null;
  sellUsd: number | null;
  cumulativeShares: number | null;
  order: "exact" | "grouped";
  transactionHashes: string[];
};
export type WalletRealizedPerformance = {
  disposedCostUsd: number;
  roi: number | null;
  closedMarkets: number;
  redeemedMarkets: number;
  wins: number;
  losses: number;
  breakeven: number;
  winRate: number | null;
  maxRealizedDrawdownUsd: number;
  realizedTimeline: { at: string; pnlUsd: number; cumulativeUsd: number }[];
};
export type WalletReconciliation = {
  method: "fifo-v1";
  status: "observations_only" | "partial" | "reconciled";
  inventoryReconciled: boolean;
  reasons: string[];
  observations: {
    tradeCount: number;
    duplicatesSkipped: number;
    invalidTrades: number;
    buyVolumeUsd: number | null;
    sellVolumeUsd: number | null;
  };
  positions: WalletReconciliationPosition[];
  performance: WalletRealizedPerformance | null;
  realizedPnlGrossUsd: number | null;
  realizedPnlNetUsd: number | null;
  unrealizedPnlGrossUsd: number | null;
};

// Exact decimal parsing and 18-place fixed-point allocation. A partially consumed
// lot retains every rounding remainder, so closing it never loses its cost/fee.
const SCALE = 10n ** 18n;
const DEFAULT_MARK_AGE_MS = 5 * 60_000;
function decimal(raw: unknown): bigint | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  if (typeof raw === "number" && (!Number.isFinite(raw) || Math.abs(raw) > Number.MAX_SAFE_INTEGER)) return null;
  const match = /^([+-]?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(String(raw).trim());
  if (!match) return null;
  const exponent = Number(match[4] ?? 0);
  if (!Number.isInteger(exponent) || Math.abs(exponent) > 36) return null;
  let digits = `${match[2]}${match[3] ?? ""}`;
  let places = (match[3]?.length ?? 0) - exponent;
  while (places > 18 && digits.endsWith("0")) { digits = digits.slice(0, -1); places--; }
  if (places > 18 || digits.length > 48) return null;
  const value = BigInt(digits || "0") * 10n ** BigInt(18 - places);
  return match[1] === "-" ? -value : value;
}
function number(value: bigint): number | null {
  const result = Number(value) / Number(SCALE);
  return Number.isFinite(result) && Math.abs(result) <= Number.MAX_SAFE_INTEGER ? result : null;
}
function time(value: unknown): number | null {
  // A timezone is required: local timezone settings must never change the result.
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return null;
  const result = Date.parse(value);
  return Number.isFinite(result) && result > 0 ? result : null;
}
function instant(value: unknown): bigint | null {
  const milliseconds = time(value);
  if (milliseconds == null || typeof value !== "string") return null;
  const fraction = /\.(\d+)(?:Z|[+-]\d{2}:\d{2})$/i.exec(value)?.[1] ?? "";
  return BigInt(Math.floor(milliseconds / 1000)) * 1_000_000_000n + BigInt(fraction.padEnd(9, "0"));
}
function evidence(value: WalletEvidence | null | undefined, asOf: bigint): boolean {
  return value?.verified === true && typeof value.sourceId === "string" && !!value.sourceId.trim()
    && typeof value.sourceUrl === "string" && !!value.sourceUrl.trim()
    && instant(value.observedAt) != null && instant(value.observedAt)! <= asOf;
}
function fee(value: WalletVerifiedFee | null | undefined, asOf: bigint): bigint | null {
  if (!value || !evidence(value.evidence, asOf)) return null;
  const amount = decimal(value.amountUsd);
  return amount != null && amount >= 0n ? amount : null;
}
function unique(values: readonly string[]): string[] { return [...new Set(values)].sort(); }
function ordinal(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

type Identity = { conditionId: string; tokenId: string | null; outcomeIndex: number; outcome: string; key: string };
function identity(conditionId: unknown, tokenId: unknown, outcomeIndex: unknown, outcome: unknown): Identity | null {
  if (typeof conditionId !== "string" || !/^0x[0-9a-f]{64}$/i.test(conditionId.trim()) || !Number.isSafeInteger(outcomeIndex) || Number(outcomeIndex) < 0) return null;
  if (tokenId != null && (typeof tokenId !== "string" || !/^(?:\d+|0x[0-9a-f]{64})$/i.test(tokenId.trim()))) return null;
  if (typeof tokenId === "string" && tokenId.trim().length > 78) return null;
  const tokenNumber = typeof tokenId === "string" ? BigInt(tokenId.trim()) : null;
  if (tokenNumber != null && tokenNumber >= 2n ** 256n) return null;
  const token = tokenNumber?.toString() ?? null;
  const condition = conditionId.trim().toLowerCase();
  const index = Number(outcomeIndex);
  return { conditionId: condition, tokenId: token, outcomeIndex: index, outcome: typeof outcome === "string" ? outcome : "",
    key: JSON.stringify([condition, token, index]) };
}
type Event = {
  key: string;
  kind: "BUY" | "SELL" | "REDEEM";
  quantity: bigint;
  gross: bigint;
  fee: bigint | null;
  at: number;
  instant: bigint;
  block: number | null;
  log: number | null;
  transactionHash?: string;
};
type Lot = { quantity: bigint; grossCost: bigint; fee: bigint | null };
type Group = { identity: Identity; events: Event[]; reasons: string[]; observedNet: bigint; firstTrade: number | null };

type Disposition = { when: bigint; basis: bigint; pnl: bigint };

/** Uses only reconciled shares. Cash flows and open-position marks are outside this realized series. */
function realizedPerformance(
  positions: WalletReconciliationPosition[],
  disposals: Disposition[],
  markets: Map<string, { pnl: bigint; redeemed: boolean }>,
): WalletRealizedPerformance | null {
  if (!disposals.length) return null;
  const basis = disposals.reduce((sum, row) => sum + row.basis, 0n);
  const cost = number(basis);
  if (cost == null) return null;
  const open = new Set(positions.filter((p) => p.status === "open").map((p) => p.conditionId));
  const closed = [...markets].filter(([condition]) => !open.has(condition)).map(([, row]) => row);
  const wins = closed.filter((row) => row.pnl > 0n).length;
  const losses = closed.filter((row) => row.pnl < 0n).length;
  const byInstant = new Map<bigint, bigint>();
  for (const row of disposals) byInstant.set(row.when, (byInstant.get(row.when) ?? 0n) + row.pnl);
  const timeline: WalletRealizedPerformance["realizedTimeline"] = [];
  let cumulative = 0n,
    peak = 0n,
    drawdown = 0n;
  for (const [time, pnl] of [...byInstant].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    cumulative += pnl;
    if (cumulative > peak) peak = cumulative;
    if (peak - cumulative > drawdown) drawdown = peak - cumulative;
    const pnlUsd = number(pnl),
      cumulativeUsd = number(cumulative);
    if (pnlUsd == null || cumulativeUsd == null) return null;
    timeline.push({ at: new Date(Number(time / 1_000_000n)).toISOString(), pnlUsd, cumulativeUsd });
  }
  const maxRealizedDrawdownUsd = number(drawdown);
  if (maxRealizedDrawdownUsd == null) return null;
  return {
    disposedCostUsd: cost,
    roi: cost > 0 ? number(cumulative)! / cost : null,
    closedMarkets: closed.length,
    redeemedMarkets: closed.filter((row) => row.redeemed).length,
    wins,
    losses,
    breakeven: closed.length - wins - losses,
    winRate: wins + losses > 0 ? wins / (wins + losses) : null,
    maxRealizedDrawdownUsd,
    realizedTimeline: timeline,
  };
}

/**
 * Only verified, complete boundary evidence can turn observations into reconciled
 * inventory/P&L. The function cannot itself verify the authenticity of evidence.
 * All cutoffs come from input; it does not read time, storage, network or a database.
 */
export function reconcileWalletTrades(input: WalletReconciliationInput): WalletReconciliation {
  const asOf = time(input.asOf);
  if (asOf == null || !input.walletId?.trim()) throw new Error("Wallet reconciliation requires a wallet ID and a valid asOf timestamp.");
  const asOfInstant = instant(input.asOf)!;
  const reasons: string[] = [];
  const groups = new Map<string, Group>();
  const seen = new Map<string, Event>();
  const tokenOwners = new Map<string, string>();
  let invalidTrades = 0, duplicatesSkipped = 0, tradeCount = 0, buyVolume = 0n, sellVolume = 0n;
  function groupFor(id: Identity): Group {
    let group = groups.get(id.key);
    if (!group) {
      group = { identity: id, events: [], reasons: [], observedNet: 0n, firstTrade: null };
      groups.set(id.key, group);
    }
    if (id.tokenId == null) group.reasons.push("token_identity_missing");
    else {
      const previous = tokenOwners.get(id.tokenId);
      if (previous && previous !== id.key) {
        group.reasons.push("token_identity_conflict");
        groups.get(previous)?.reasons.push("token_identity_conflict");
      } else tokenOwners.set(id.tokenId, id.key);
    }
    return group;
  }
  for (const trade of input.trades) {
    const id = identity(trade.condition_id, trade.token_id, trade.outcome_index, trade.outcome);
    const quantity = decimal(trade.size), price = decimal(trade.price), at = time(trade.timestamp);
    if (!id || trade.wallet_id !== input.walletId || quantity == null || quantity <= 0n || price == null || price < 0n || price > SCALE
      || at == null || instant(trade.timestamp)! > asOfInstant || typeof trade.transaction_hash !== "string"
      || !/^0x[0-9a-f]{64}$/i.test(trade.transaction_hash) || !["BUY", "SELL"].includes(trade.side)
      || (trade.block_number != null && ordinal(trade.block_number) == null) || (trade.log_index != null && ordinal(trade.log_index) == null)
      || quantity * price % SCALE !== 0n) {
      invalidTrades++;
      continue;
    }
    const group = groupFor(id);
    const block = ordinal(trade.block_number), log = ordinal(trade.log_index);
    const eventInstant = instant(trade.timestamp)!;
    const key = JSON.stringify([trade.transaction_hash.toLowerCase(), id.key, trade.wallet_id, trade.side, quantity.toString(), price.toString(), eventInstant.toString(), log]);
    const event: Event = {
      key,
      kind: trade.side as "BUY" | "SELL",
      quantity,
      gross: (quantity * price) / SCALE,
      fee: fee(trade.feeUsd, asOfInstant),
      at,
      instant: eventInstant,
      block,
      log,
      transactionHash: trade.transaction_hash.toLowerCase(),
    };
    const previous = seen.get(key);
    if (previous) {
      duplicatesSkipped++;
      if (previous.block !== event.block || (previous.fee != null && event.fee != null && previous.fee !== event.fee))
        group.reasons.push("conflicting_duplicate");
      else if (previous.fee == null && event.fee != null) previous.fee = event.fee;
      continue;
    }
    seen.set(key, event);
    group.events.push(event);
    group.firstTrade = group.firstTrade == null ? at : Math.min(group.firstTrade, at);
    group.observedNet += trade.side === "BUY" ? quantity : -quantity;
    tradeCount++;
    if (trade.side === "BUY") buyVolume += event.gross; else sellVolume += event.gross;
  }
  if (invalidTrades) reasons.push("invalid_trades");

  const coverage = input.coverage, opening = input.openingInventory, final = input.finalInventory;
  const from = instant(coverage?.from), through = instant(coverage?.through);
  if (!coverage) reasons.push("coverage_missing");
  else if (coverage.walletId !== input.walletId || !coverage.tradesComplete || !coverage.inventoryEventsComplete || !evidence(coverage.evidence, asOfInstant)
    || from == null || through == null || from > asOfInstant || through < asOfInstant || through < from) reasons.push("coverage_incomplete");
  if (!opening) reasons.push("opening_inventory_missing");
  else if (opening.walletId !== input.walletId || !opening.complete || !evidence(opening.evidence, asOfInstant) || from == null || instant(opening.at) !== from)
    reasons.push("opening_inventory_unverified");
  if (!final) reasons.push("final_inventory_missing");
  else if (final.walletId !== input.walletId || !final.complete || !evidence(final.evidence, asOfInstant) || instant(final.at) !== asOfInstant)
    reasons.push("final_inventory_unverified");

  const openingLots = new Map<string, Lot>();
  for (const position of opening?.positions ?? []) {
    const id = identity(position.conditionId, position.tokenId, position.outcomeIndex, position.outcome);
    const quantity = decimal(position.quantity), cost = decimal(position.costBasisUsd);
    if (!id || quantity == null || quantity < 0n || cost == null || cost < 0n || (quantity === 0n && cost !== 0n)) {
      reasons.push("opening_cost_missing_or_invalid");
      continue;
    }
    const group = groupFor(id);
    if (openingLots.has(id.key)) group.reasons.push("duplicate_opening_inventory");
    else openingLots.set(id.key, { quantity, grossCost: cost, fee: quantity === 0n ? 0n : fee(position.acquisitionFeesUsd, asOfInstant) });
  }
  const finalQuantities = new Map<string, bigint>();
  for (const position of final?.positions ?? []) {
    const id = identity(position.conditionId, position.tokenId, position.outcomeIndex, position.outcome);
    const quantity = decimal(position.quantity);
    if (!id || quantity == null || quantity < 0n) { reasons.push("final_inventory_invalid"); continue; }
    const group = groupFor(id);
    if (finalQuantities.has(id.key)) group.reasons.push("duplicate_final_inventory");
    else finalQuantities.set(id.key, quantity);
  }

  const seenRedemptions = new Map<string, string>();
  for (const redemption of input.redemptions ?? []) {
    const id = identity(redemption.conditionId, redemption.tokenId, redemption.outcomeIndex, redemption.outcome);
    const quantity = decimal(redemption.quantity), payout = decimal(redemption.payoutUsd), at = time(redemption.at);
    if (!id || redemption.walletId !== input.walletId || !redemption.id?.trim() || quantity == null || quantity <= 0n || payout == null || payout < 0n || payout > quantity
      || at == null || instant(redemption.at)! > asOfInstant) { reasons.push("redemption_invalid"); continue; }
    const group = groupFor(id);
    const event: Event = { key: redemption.id, kind: "REDEEM", quantity, gross: payout, fee: fee(redemption.feeUsd, asOfInstant),
      at, instant: instant(redemption.at)!, block: ordinal(redemption.blockNumber), log: ordinal(redemption.logIndex) };
    const fingerprint = JSON.stringify([id.key, quantity.toString(), payout.toString(), event.instant.toString(), event.block, event.log, event.fee?.toString() ?? null]);
    const previous = seenRedemptions.get(redemption.id);
    if (previous) {
      if (previous !== fingerprint) reasons.push("conflicting_redemption");
      continue;
    }
    seenRedemptions.set(redemption.id, fingerprint);
    if (!evidence(redemption.evidence, asOfInstant)) group.reasons.push("redemption_unverified");
    group.events.push(event);
  }

  const baseReasons = unique(reasons);
  const positions: WalletReconciliationPosition[] = [];
  const disposals: Disposition[] = [];
  const markets = new Map<string, { pnl: bigint; redeemed: boolean }>();
  for (const group of [...groups.values()].sort((a, b) => a.identity.key.localeCompare(b.identity.key))) {
    const hardReasons = [...group.reasons, ...baseReasons];
    const events = [...group.events].sort((a, b) => a.instant < b.instant ? -1 : a.instant > b.instant ? 1 : 0);
    const observedTimeline: WalletObservedStep[] = [];
    let cumulativeShares = 0n;
    const recordStep = (batch: Event[], order: WalletObservedStep["order"]) => {
      const buys = batch.filter((event) => event.kind === "BUY");
      const sells = batch.filter((event) => event.kind === "SELL");
      if (!buys.length && !sells.length) return;
      const buyShares = buys.reduce((sum, event) => sum + event.quantity, 0n);
      const sellShares = sells.reduce((sum, event) => sum + event.quantity, 0n);
      cumulativeShares += buyShares - sellShares;
      observedTimeline.push({
        at: new Date(batch[0]!.at).toISOString(),
        order,
        tradeCount: buys.length + sells.length,
        buyShares: number(buyShares),
        sellShares: number(sellShares),
        buyUsd: number(buys.reduce((sum, event) => sum + event.gross, 0n)),
        sellUsd: number(sells.reduce((sum, event) => sum + event.gross, 0n)),
        cumulativeShares: number(cumulativeShares),
        transactionHashes: unique(
          batch.flatMap((event) => (event.transactionHash ? [event.transactionHash] : [])),
        ),
      });
    };
    for (let start = 0; start < events.length;) {
      let end = start + 1;
      while (end < events.length && events[end]!.instant === events[start]!.instant) end++;
      if (end - start > 1) {
        const simultaneous = events.slice(start, end);
        const onChainOrder = simultaneous.every(event => event.block != null && event.log != null)
          && new Set(simultaneous.map(event => `${event.block}:${event.log}`)).size === simultaneous.length;
        if (!onChainOrder) {
          hardReasons.push("ambiguous_event_order");
          recordStep(simultaneous, "grouped");
        } else {
          simultaneous.sort((a, b) => a.block! - b.block! || a.log! - b.log!);
          events.splice(start, end - start, ...simultaneous);
          for (const event of simultaneous) recordStep([event], "exact");
        }
      } else recordStep([events[start]!], "exact");
      start = end;
    }
    if (from != null && events.some(event => event.instant <= from)) hardReasons.push("event_outside_coverage");
    const initial = openingLots.get(group.identity.key);
    const lots: Lot[] = initial && initial.quantity > 0n ? [{ ...initial }] : [];
    let realizedGross = 0n,
      realizedNet = 0n,
      feesKnown = !initial || initial.quantity === 0n || initial.fee != null;
    let available = initial?.quantity ?? 0n,
      head = 0;
    const positionDisposals: Disposition[] = [];
    let redeemed = false;
    for (const event of events) {
      feesKnown &&= event.fee != null;
      if (event.kind === "BUY") {
        available += event.quantity;
        lots.push({ quantity: event.quantity, grossCost: event.gross, fee: event.fee });
        continue;
      }
      if (available < event.quantity) {
        hardReasons.push("acquisition_cost_missing");
        continue;
      }
      let remaining = event.quantity,
        cost = 0n,
        acquisitionFees = 0n;
      while (remaining > 0n) {
        const lot = lots[head]!;
        const take = remaining < lot.quantity ? remaining : lot.quantity;
        const allocatedCost =
          take === lot.quantity ? lot.grossCost : (lot.grossCost * take) / lot.quantity;
        const allocatedFee =
          lot.fee == null
            ? null
            : take === lot.quantity
              ? lot.fee
              : (lot.fee * take) / lot.quantity;
        cost += allocatedCost;
        if (allocatedFee != null) acquisitionFees += allocatedFee;
        else feesKnown = false;
        lot.quantity -= take;
        lot.grossCost -= allocatedCost;
        if (allocatedFee != null && lot.fee != null) lot.fee -= allocatedFee;
        if (lot.quantity === 0n) head++;
        remaining -= take;
      }
      available -= event.quantity;
      realizedGross += event.gross - cost;
      const realized = event.gross - cost - acquisitionFees - (event.fee ?? 0n);
      realizedNet += realized;
      redeemed ||= event.kind === "REDEEM";
      positionDisposals.push({ when: event.instant, basis: cost + acquisitionFees, pnl: realized });
    }
    const quantity = lots.reduce((sum, lot) => sum + lot.quantity, 0n);
    const costBasis = lots.reduce((sum, lot) => sum + lot.grossCost, 0n);
    if (final && quantity !== (finalQuantities.get(group.identity.key) ?? 0n)) hardReasons.push("final_inventory_mismatch");
    const positionReasons = unique(hardReasons);
    const inventoryKnown = positionReasons.length === 0;
    if (inventoryKnown && !feesKnown) positionReasons.push("fees_unverified");
    let unrealized: bigint | null = quantity === 0n ? 0n : null;
    if (inventoryKnown && quantity > 0n) {
      const candidates = (input.marks ?? []).filter(mark => identity(mark.conditionId, mark.tokenId, mark.outcomeIndex, mark.outcome)?.key === group.identity.key);
      const maxAge = input.maxMarkAgeMs ?? DEFAULT_MARK_AGE_MS;
      const valid = candidates.filter(mark => {
        const at = instant(mark.at), price = decimal(mark.price);
        return at != null && at <= asOfInstant && price != null && price >= 0n && price <= SCALE && evidence(mark.evidence, asOfInstant)
          && (mark.kind === "final_payout" || (Number.isSafeInteger(maxAge) && maxAge >= 0 && asOfInstant - at <= BigInt(maxAge) * 1_000_000n));
      }).sort((a, b) => instant(a.at)! < instant(b.at)! ? 1 : instant(a.at)! > instant(b.at)! ? -1 : 0);
      const selected = valid[0];
      if (!selected) positionReasons.push(candidates.length ? "mark_unverified_or_stale" : "mark_missing");
      else if (valid.some(mark => instant(mark.at) === instant(selected.at) && decimal(mark.price) !== decimal(selected.price))) positionReasons.push("conflicting_marks");
      else if (quantity * decimal(selected.price)! % SCALE !== 0n) positionReasons.push("mark_precision_unsupported");
      else unrealized = quantity * decimal(selected.price)! / SCALE - costBasis;
    }
    const output: WalletReconciliationPosition = {
      conditionId: group.identity.conditionId, tokenId: group.identity.tokenId, outcomeIndex: group.identity.outcomeIndex, outcome: group.identity.outcome,
      observedNetShares: number(group.observedNet),
      observedTimeline,
      quantity: inventoryKnown ? number(quantity) : null,
      grossCostBasisUsd: inventoryKnown ? number(costBasis) : null,
      realizedPnlGrossUsd: inventoryKnown ? number(realizedGross) : null,
      realizedPnlNetUsd: inventoryKnown && feesKnown ? number(realizedNet) : null,
      unrealizedPnlGrossUsd: inventoryKnown && unrealized != null ? number(unrealized) : null,
      status: inventoryKnown ? quantity === 0n ? "closed" : "open" : "unreconciled",
      reasons: unique(positionReasons), firstTradeAt: group.firstTrade == null ? null : new Date(group.firstTrade).toISOString(),
      lastEventAt: events.length ? new Date(events[events.length - 1]!.at).toISOString() : null,
    };
    if (output.observedNetShares == null || (inventoryKnown && [output.quantity, output.grossCostBasisUsd, output.realizedPnlGrossUsd].some(value => value == null))) {
      output.reasons = unique([...output.reasons, "numeric_range_exceeded"]);
      output.status = "unreconciled";
      output.quantity = output.grossCostBasisUsd = output.realizedPnlGrossUsd = output.realizedPnlNetUsd = output.unrealizedPnlGrossUsd = null;
    }
    positions.push(output);
    if (output.realizedPnlNetUsd != null && positionDisposals.length) {
      for (const disposal of positionDisposals) disposals.push(disposal);
      const previous = markets.get(output.conditionId);
      markets.set(output.conditionId, {
        pnl: (previous?.pnl ?? 0n) + realizedNet,
        redeemed: Boolean(previous?.redeemed || redeemed),
      });
    }
  }
  const inventoryReconciled = baseReasons.length === 0 && positions.every(position => position.status !== "unreconciled");
  const allReasons = unique([...baseReasons, ...positions.flatMap(position => position.reasons)]);
  const sum = (field: "realizedPnlGrossUsd" | "realizedPnlNetUsd" | "unrealizedPnlGrossUsd") => {
    if (!inventoryReconciled || positions.some(position => position[field] == null)) return null;
    const total = positions.reduce((value, position) => value + position[field]!, 0);
    return Number.isFinite(total) && Math.abs(total) <= Number.MAX_SAFE_INTEGER ? total : null;
  };
  const net = sum("realizedPnlNetUsd");
  return {
    method: "fifo-v1",
    status: inventoryReconciled
      ? allReasons.length
        ? "partial"
        : "reconciled"
      : positions.some((position) => position.status !== "unreconciled")
        ? "partial"
        : "observations_only",
    inventoryReconciled,
    reasons: allReasons,
    observations: {
      tradeCount,
      duplicatesSkipped,
      invalidTrades,
      buyVolumeUsd: invalidTrades ? null : number(buyVolume),
      sellVolumeUsd: invalidTrades ? null : number(sellVolume),
    },
    positions,
    performance: net == null ? null : realizedPerformance(positions, disposals, markets),
    realizedPnlGrossUsd: sum("realizedPnlGrossUsd"),
    realizedPnlNetUsd: net,
    unrealizedPnlGrossUsd: sum("unrealizedPnlGrossUsd"),
  };
}
