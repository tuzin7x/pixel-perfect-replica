import { conditionKey } from "@/lib/terminal-market-links";
import { terminalTradeValue } from "@/lib/pro-terminal-view";
import type { LargeMovement } from "@/features/terminal/lib/terminal-large-movements";

/**
 * Read-only, bounded presentation of observed fills. It is NOT order-book
 * liquidity, a prediction, a manipulation verdict or a whole-market total.
 */
export type ObservedMarketTrade = {
  id: string;
  condition_id: string;
  timestamp: string;
  side: string;
  outcome?: string | null;
  wallet_id?: string | null;
  wallet?: {
    address: string;
    alias?: string | null;
  } | null;
  value_usd?: unknown;
  size?: unknown;
  price?: unknown;
};

export type WindowFlow = {
  minutes: 1 | 5 | 15;
  tradeCount: number;
  buyCount: number;
  buyUsd: number | null;
  leaders: Array<{ name: string; usd: number; percent: number }>;
  complete: boolean;
};

export type NotableWallet = {
  id: string;
  address: string | null;
  alias: string | null;
  tradeCount: number;
  observedUsd: number | null;
};

const minutes = [1, 5, 15] as const;
const validTime = (at: string) => {
  const ms = Date.parse(at);
  return Number.isFinite(ms) ? ms : null;
};
const isWalletAddress = (value: unknown): value is string =>
  typeof value === "string" && /^0x[0-9a-f]{40}$/i.test(value);

function sumObservedUsd(trades: readonly ObservedMarketTrade[]): number | null {
  let sum = 0;
  for (const trade of trades) {
    const value = terminalTradeValue(trade);
    if (value === null || value < 0) return null;
    sum += value;
  }
  return Number.isFinite(sum) ? sum : null;
}

export function projectLiveMarket(
  trades: readonly ObservedMarketTrade[],
  conditionId: string,
  asOf: number,
  movements: readonly LargeMovement[],
) {
  const condition = conditionKey(conditionId);
  const rows = Number.isFinite(asOf) && asOf > 0
    ? trades.filter((trade) =>
        conditionKey(trade.condition_id) === condition &&
        validTime(trade.timestamp) !== null &&
        validTime(trade.timestamp)! <= asOf,
      ).sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
    : [];

  const windows: WindowFlow[] = minutes.map((n) => {
    const recent = rows.filter((trade) => Date.parse(trade.timestamp) >= asOf - n * 60_000);
    const buys = recent.filter((trade) => trade.side === "BUY");
    const buyUsd = sumObservedUsd(buys);
    const named = buys.every((trade) => typeof trade.outcome === "string" && !!trade.outcome.trim());
    const complete = buyUsd !== null && named;
    const byOutcome = new Map<string, number>();

    if (complete) {
      for (const trade of buys) {
        const name = trade.outcome!.trim();
        byOutcome.set(name, (byOutcome.get(name) ?? 0) + terminalTradeValue(trade)!);
      }
    }
    const leaders = complete && buyUsd !== null && buyUsd > 0
      ? [...byOutcome].map(([name, usd]) => ({
          name, usd, percent: (usd / buyUsd) * 100,
        })).sort((a, b) => b.usd - a.usd || a.name.localeCompare(b.name))
      : [];
    return {
      minutes: n,
      tradeCount: recent.length,
      buyCount: buys.length,
      buyUsd,
      leaders,
      complete,
    };
  });

  const observedMoves = movements.filter((move) => conditionKey(move.conditionId) === condition);
  const relevantWalletIds = new Set(observedMoves.flatMap((move) => move.walletIds));
  const wallets = new Map<string, ObservedMarketTrade[]>();
  for (const row of rows) {
    if (!row.wallet_id || !relevantWalletIds.has(row.wallet_id)) continue;
    const existing = wallets.get(row.wallet_id) ?? [];
    existing.push(row);
    wallets.set(row.wallet_id, existing);
  }
  const notableWallets: NotableWallet[] = [...wallets].map(([id, walletTrades]) => {
    const identity = walletTrades.find((trade) => isWalletAddress(trade.wallet?.address))?.wallet;
    return {
      id,
      address: identity && isWalletAddress(identity.address) ? identity.address : null,
      alias: identity?.alias?.trim() || null,
      tradeCount: walletTrades.length,
      observedUsd: sumObservedUsd(walletTrades),
    };
  }).sort((a, b) =>
    (b.observedUsd ?? -1) - (a.observedUsd ?? -1) ||
    b.tradeCount - a.tradeCount ||
    a.id.localeCompare(b.id),
  ).slice(0, 6);

  const lastFifteen = rows.filter((trade) =>
    trade.side === "BUY" && Date.parse(trade.timestamp) >= asOf - 15 * 60_000,
  );
  const fifteenUsd = sumObservedUsd(lastFifteen);
  const identified = lastFifteen.every((trade) => !!trade.wallet_id);
  let concentration: number | null = null;
  if (identified && fifteenUsd !== null && fifteenUsd > 0) {
    const totals = new Map<string, number>();
    for (const trade of lastFifteen) {
      const id = trade.wallet_id!;
      totals.set(id, (totals.get(id) ?? 0) + terminalTradeValue(trade)!);
    }
    concentration = (Math.max(...totals.values()) / fifteenUsd) * 100;
  }

  return {
    windows,
    recent: rows.slice(0, 10),
    lastTradeAt: rows[0]?.timestamp ?? null,
    notableWallets,
    concentration,
    sideSwitches: observedMoves.filter((move) => move.kind === "side-switch").length,
    largeMoves: observedMoves.length,
    limited: rows.length >= 200,
  };
}
