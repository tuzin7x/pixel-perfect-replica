import { terminalNumber, terminalTradeValue } from "@/lib/pro-terminal-view";

const MIN = 60_000;
const BUCKET = 15 * MIN;
export const TERMINAL_SCORE_VERSION = "radar-series-v1" as const;
export const COMPOSITE_TRADE_WINDOW_MS = 9 * BUCKET;
type Trade = Parameters<typeof terminalTradeValue>[0] & {
  id?: string;
  timestamp: string;
  wallet_id: string | null;
  side?: string;
};
type Book = { observedAt: string; mid1: number; mid2: number };
export type VerifiedTiming = {
  through: string;
  from: string;
  events: { occurredAt: string; sourceUrl: string }[];
  largeTradeUsd: number;
};
export type RadarComponents = {
  volume: number | null;
  concentration: number | null;
  timing: number | null;
  odds: number | null;
};

export function radarBand(score: number) {
  if (score >= 85) return "Crítica";
  if (score >= 70) return "Relevante";
  if (score >= 50) return "Atenção";
  return "Normal";
}

/** Market observations only. Missing components cannot be renormalized into a score. */
export function terminalCompositeScore(input: {
  asOf: number;
  trades: Trade[];
  opening?: Book;
  latest?: Book;
  timing?: VerifiedTiming;
}) {
  const components: RadarComponents = {
    volume: null,
    concentration: null,
    timing: null,
    odds: null,
  };
  const { asOf } = input;
  const seen = new Set<string>();
  const trades = input.trades.flatMap((trade) => {
    if (trade.id && seen.has(trade.id)) return [];
    if (trade.id) seen.add(trade.id);
    return [
      {
        time: Date.parse(trade.timestamp),
        amount: terminalTradeValue(trade),
        wallet: trade.wallet_id,
        side: trade.side,
      },
    ];
  });
  const recent = trades.filter((t) => t.time > asOf - BUCKET && t.time <= asOf);
  const validTimes = trades.every((t) => Number.isFinite(t.time));
  const recentDollars = recent.reduce((sum, t) => sum + (t.amount ?? 0), 0);
  if (validTimes && recent.length && recentDollars > 0 && recent.every((t) => t.amount != null)) {
    const history = Array.from({ length: 8 }, () => ({ count: 0, dollars: 0, valid: true }));
    for (const trade of trades) {
      if (trade.time > asOf - BUCKET || trade.time <= asOf - COMPOSITE_TRADE_WINDOW_MS) continue;
      const index = Math.floor((asOf - BUCKET - trade.time) / BUCKET);
      const bucket = history[index];
      if (!bucket) continue;
      bucket.count++;
      if (trade.amount == null) bucket.valid = false;
      else bucket.dollars += trade.amount;
    }
    if (history.every((bucket) => bucket.count && bucket.valid)) {
      const baseline = history.reduce((sum, bucket) => sum + bucket.dollars, 0) / 8;
      if (baseline > 0)
        components.volume = Math.min(100, Math.max(0, (recentDollars / baseline - 1) * 100));
    }
    if (recent.every((t) => t.wallet)) {
      const byWallet = new Map<string, number>();
      for (const trade of recent)
        byWallet.set(trade.wallet!, (byWallet.get(trade.wallet!) ?? 0) + trade.amount!);
      components.concentration = Math.min(
        100,
        ([...byWallet.values()]
          .sort((a, b) => b - a)
          .slice(0, 3)
          .reduce((a, b) => a + b, 0) /
          recentDollars) *
          100,
      );
    }
    const timing = input.timing;
    if (
      timing &&
      Date.parse(timing.from) <= asOf - BUCKET &&
      Date.parse(timing.through) >= asOf &&
      timing.largeTradeUsd > 0 &&
      Number.isFinite(timing.largeTradeUsd) &&
      timing.events.every(
        (event) =>
          /^https:\/\//.test(event.sourceUrl) && Number.isFinite(Date.parse(event.occurredAt)),
      )
    ) {
      const events = timing.events
        .map((event) => Date.parse(event.occurredAt))
        .filter((at) => at <= asOf);
      const large = recent.filter((t) => t.amount! >= timing.largeTradeUsd);
      if (large.length)
        components.timing =
          (large.filter((t) => events.some((at) => t.time <= at && t.time >= at - 5 * MIN)).length /
            large.length) *
          100;
    }
  }
  const { opening, latest } = input;
  const validMid = (raw: unknown) => {
    const mid = terminalNumber(raw);
    return mid != null && mid > 0 && mid < 1;
  };
  if (
    opening &&
    latest &&
    Date.parse(opening.observedAt) < Date.parse(latest.observedAt) &&
    Date.parse(latest.observedAt) <= asOf &&
    Date.parse(latest.observedAt) >= asOf - BUCKET &&
    [opening.mid1, opening.mid2, latest.mid1, latest.mid2].every(validMid)
  ) {
    const deviation = Math.max(
      Math.abs(opening.mid1 - latest.mid1),
      Math.abs(opening.mid2 - latest.mid2),
    );
    components.odds = Math.min(100, deviation * 1_000);
  }
  const { volume, concentration, timing, odds } = components;
  const score =
    volume == null || concentration == null || timing == null || odds == null
      ? null
      : Math.round(volume * 0.35 + concentration * 0.25 + timing * 0.2 + odds * 0.2);
  const validRecent = validTimes && recent.length > 0 && recent.every((t) => t.amount != null);
  return {
    version: TERMINAL_SCORE_VERSION,
    components,
    score,
    band: score == null ? null : radarBand(score),
    coverage: {
      components: Object.values(components).filter((value) => value != null).length,
      trades15m: validTimes ? recent.length : null,
      wallets15m: recent.every((t) => t.wallet) ? new Set(recent.map((t) => t.wallet)).size : null,
      volume15m: validRecent ? recentDollars : null,
      buys15m:
        validRecent && recent.every((t) => t.side === "BUY" || t.side === "SELL")
          ? recent.filter((t) => t.side === "BUY").reduce((sum, t) => sum + t.amount!, 0)
          : null,
      sells15m:
        validRecent && recent.every((t) => t.side === "BUY" || t.side === "SELL")
          ? recent.filter((t) => t.side === "SELL").reduce((sum, t) => sum + t.amount!, 0)
          : null,
    },
  };
}
