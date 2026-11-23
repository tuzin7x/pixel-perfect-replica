import { analyzeLargeMovements, DEFAULT_LARGE_TRADE_USD, normalizeLargeTradeThreshold, type LargeWalletTrade, type LargeMovementAnalysis, type LargeMovement } from "@/features/terminal/lib/terminal-large-movements";
import { terminalTradeValue } from "@/lib/pro-terminal-view";

/** Keep small fills in the ledger for reconstruction, but not as dashboard opportunities. */
export function relevantTerminalTrades<T extends LargeWalletTrade>(rows: readonly T[], asOf: number, minimumUsd = DEFAULT_LARGE_TRADE_USD): T[] {
  const ids = new Set(analyzeLargeMovements(rows, minimumUsd, asOf).movements
    .filter(m => m.kind === "large-buy" || m.kind === "large-sell")
    .flatMap(m => m.tradeIds));
  return rows.filter(row => ids.has(row.id));
}

export function individualTransactionAnalysis(analysis: LargeMovementAnalysis, minimumUsd: number): LargeMovementAnalysis {
  const minimum = normalizeLargeTradeThreshold(minimumUsd);
  const individualIds = new Set(analysis.movements
    .filter(m => m.kind === "large-buy" || m.kind === "large-sell")
    .flatMap(m => m.tradeIds));
  return {
    wallets: new Map([...analysis.wallets].filter(([, value]) => value.largestTradeUsd >= minimum)),
    qualifyingPairs: new Set(analysis.movements
      .filter(m => m.kind === "large-buy" || m.kind === "large-sell")
      .flatMap(m => m.walletIds.map(w => JSON.stringify([w, m.conditionId])))),
    movements: analysis.movements.filter(m => m.tradeIds.some(id => individualIds.has(id))),
  };
}

/** An event is verifiable only when all its ledger evidence is present and coherent. */
export function terminalMovementEvidence(movement: LargeMovement, rows: readonly LargeWalletTrade[], asOf: number) {
  const ids = new Set(movement.tradeIds);
  const evidence = rows.filter(r => ids.has(r.id)).sort((a,b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  const validated = analyzeLargeMovements(evidence, 0.01, asOf).movements;
  const validIds = new Set(validated.filter(m => m.kind === "large-buy" || m.kind === "large-sell").flatMap(m => m.tradeIds));
  const complete = ids.size > 0 && evidence.length === ids.size && evidence.every(r => validIds.has(r.id) &&
    r.condition_id.toLowerCase() === movement.conditionId && r.wallet_id != null && movement.walletIds.includes(r.wallet_id));
  const sells = evidence.filter(r => r.side === "SELL"), buys = evidence.filter(r => r.side === "BUY");
  const sold = sells[0]?.outcome_index, bought = buys[0]?.outcome_index;
  const switchVerified = movement.kind !== "side-switch" || (movement.walletIds.length === 1 &&
    (sold === 0 || sold === 1) && (bought === 0 || bought === 1) && sold !== bought &&
    sells.every(r => r.outcome_index === sold) && buys.every(r => r.outcome_index === bought) &&
    Date.parse(sells.at(-1)?.timestamp ?? "") < Date.parse(buys[0]?.timestamp ?? ""));
  return {
    verified: complete && switchVerified,
    rows: evidence.map(r => ({ ...r, usd: terminalTradeValue(r) })),
    unknown: "Saldo completo, intenção e lucro não verificados. Sem placar datado nesta evidência, não sabemos se o lado estava ganhando ou perdendo.",
  };
}