import { conditionKey } from "@/lib/terminal-market-links";
import { terminalNumber } from "@/lib/pro-terminal-view";

export type TerminalMarkerTrade = {
  id: string;
  condition_id: string;
  timestamp: string;
  received_at: string;
  created_at: string;
  side: string;
  outcome: string;
  value_usd: unknown;
};

export type TerminalPriceMarker = {
  id: string;
  at: string;
  epoch: number;
  side: "BUY" | "SELL";
  outcome: string;
  usd: number;
};

/** Largest recorded fills inside the chart's verified condition and observed time domain. */
export function terminalPriceMarkers(
  condition: string,
  asOf: number,
  ticks: readonly { at: string; midpoint1: number | null; midpoint2: number | null }[],
  trades: readonly TerminalMarkerTrade[],
): TerminalPriceMarker[] {
  const canonical = conditionKey(condition);
  if (!/^0x[0-9a-f]{64}$/.test(canonical) || !Number.isFinite(asOf)) return [];
  const times = ticks
    .filter((tick) => tick.midpoint1 != null && tick.midpoint2 != null)
    .map((tick) => Date.parse(tick.at))
    .filter((at) => Number.isFinite(at) && at <= asOf);
  const start = Math.min(...times);
  const end = Math.max(...times);
  if (!Number.isFinite(start) || start >= end) return [];

  const byId = new Map<string, TerminalPriceMarker>();
  for (const trade of trades) {
    const epoch = Date.parse(trade.timestamp);
    const received = Date.parse(trade.received_at);
    const stored = Date.parse(trade.created_at);
    const usd = terminalNumber(trade.value_usd);
    if (
      !trade.id ||
      byId.has(trade.id) ||
      conditionKey(trade.condition_id) !== canonical ||
      !Number.isFinite(epoch) ||
      epoch < start ||
      epoch > end ||
      !(epoch <= received && received <= asOf && epoch <= stored && stored <= asOf) ||
      (trade.side !== "BUY" && trade.side !== "SELL") ||
      usd == null ||
      usd <= 0
    )
      continue;
    byId.set(trade.id, {
      id: trade.id,
      epoch,
      at: trade.timestamp,
      side: trade.side,
      outcome: trade.outcome,
      usd,
    });
  }
  return [...byId.values()]
    .sort((a, b) => b.usd - a.usd || b.epoch - a.epoch || a.id.localeCompare(b.id))
    .slice(0, 5)
    .sort((a, b) => a.epoch - b.epoch || a.id.localeCompare(b.id));
}
