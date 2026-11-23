import { conditionKey } from "@/lib/terminal-market-links";
import { terminalTradeValue } from "@/lib/pro-terminal-view";

export const flowWindows = {
  "15m": 15 * 60_000,
  "1h": 3600_000,
  "24h": 86400_000,
  total: null,
} as const;
export type FlowWindow = keyof typeof flowWindows;
export type FlowTrade = Parameters<typeof terminalTradeValue>[0] & {
  condition_id: string;
  timestamp: string;
  side: string;
  wallet_id?: string | null;
  outcome_index?: number;
  outcome?: string;
};

function sumFlows(rows: readonly FlowTrade[]) {
  let buys: number | null = 0;
  let sells: number | null = 0;
  for (const row of rows) {
    const value = terminalTradeValue(row);
    if (row.side === "BUY") buys = buys != null && value != null ? buys + value : null;
    else if (row.side === "SELL") sells = sells != null && value != null ? sells + value : null;
    else {
      buys = null;
      sells = null;
    }
  }
  return {
    buys,
    sells,
    gross: buys != null && sells != null ? buys + sells : null,
    net: buys != null && sells != null ? buys - sells : null,
    count: rows.length,
  };
}

export function flowWindowRows(rows: readonly FlowTrade[], window: FlowWindow, asOf: number) {
  const duration = flowWindows[window];
  return rows.filter((row) => {
    const at = Date.parse(row.timestamp);
    return Number.isFinite(at) && at <= asOf && (duration == null || at >= asOf - duration);
  });
}

/** Outcome indices are local to a condition. Never sum outcome 0 across different markets. */
export function marketOutcomeFlows(rows: readonly FlowTrade[]) {
  const outcomes = new Map<
    string,
    { rows: FlowTrade[]; conditionId: string; index: number | null; labels: Set<string> }
  >();
  const walletVolumes = new Map<string, number>();
  let largest: { usd: number; side: string; at: string } | null = null;
  let knownWalletRows = 0;
  for (const trade of rows) {
    const conditionId = conditionKey(trade.condition_id);
    const index =
      Number.isSafeInteger(trade.outcome_index) && trade.outcome_index! >= 0
        ? trade.outcome_index!
        : null;
    const key = JSON.stringify([conditionId, index]);
    const entry = outcomes.get(key) ?? { rows: [], conditionId, index, labels: new Set() };
    entry.rows.push(trade);
    if (trade.outcome?.trim()) entry.labels.add(trade.outcome.trim());
    outcomes.set(key, entry);
    const usd = terminalTradeValue(trade);
    if (usd != null) {
      if (!largest || usd > largest.usd || (usd === largest.usd && trade.timestamp > largest.at))
        largest = { usd, side: trade.side, at: trade.timestamp };
      if (trade.wallet_id) {
        knownWalletRows++;
        walletVolumes.set(trade.wallet_id, (walletVolumes.get(trade.wallet_id) ?? 0) + usd);
      }
    }
  }
  const totals = sumFlows(rows);
  const share =
    totals.gross != null && totals.gross > 0 && knownWalletRows === rows.length
      ? [...walletVolumes.values()]
          .sort((a, b) => b - a)
          .slice(0, 3)
          .reduce((a, b) => a + b, 0) / totals.gross
      : null;
  return {
    ...totals,
    top3WalletShare: share,
    largestTrade: totals.gross != null ? largest : null,
    outcomes: [...outcomes].map(([key, group]) => ({
      key,
      conditionId: group.conditionId,
      label: group.index != null && group.labels.size === 1 ? [...group.labels][0]! : null,
      ...sumFlows(group.rows),
    })),
  };
}
