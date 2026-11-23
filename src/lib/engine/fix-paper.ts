/**
 * "Se você tivesse seguido o índice" (owner 2026-11-23): one simulated US$ 10 entry on the money side the first time a
 * match reaches "Suspeita alta", at the last observed price of that side + 1¢ and the Polymarket taker fee. Results come
 * from the official winner (series market only). Pure. Simulation only: never a real order, never a pick.
 */
import type { IntegrityInput, Side } from "./match-integrity";

export const FIX_PAPER = { version: "fix-paper-v1", stakeUsd: 10, slippage: 0.01, maxPrice: 0.95, feeRate: 0.05 } as const;
export const fixFeeUsd = (stake: number, price: number) => (stake / price) * FIX_PAPER.feeRate * price * (1 - price);

export function fixPaperEntryNow(input: IntegrityInput, side: Side, now: number) {
  const series = input.markets.find((m) => m.kind === "series" && m.outcomeSide.includes(side));
  if (!series) return null;
  const fills = input.trades.filter((t) => t.conditionId === series.conditionId && t.ts <= now && t.price > 0.01 && t.price < 0.99).sort((a, b) => a.ts - b.ts);
  const last = fills[fills.length - 1];
  if (!last) return null;
  const lastSide = series.outcomeSide[last.outcomeIndex === 1 ? 1 : 0];
  if (!lastSide) return null;
  const sidePrice = lastSide === side ? last.price : 1 - last.price;
  const price = Math.round(Math.min(0.99, sidePrice + FIX_PAPER.slippage) * 1000) / 1000;
  if (price > FIX_PAPER.maxPrice) return null;
  return { side, team: side === "A" ? input.teamA : input.teamB, conditionId: series.conditionId, marketLabel: series.label, price,
    stakeUsd: FIX_PAPER.stakeUsd, feeUsd: Math.round(fixFeeUsd(FIX_PAPER.stakeUsd, price) * 10_000) / 10_000 };
}

export interface PaperRow { matchId: string; side: Side; price: number; stakeUsd: number; feeUsd: number }
export interface PaperOutcome { matchId: string; status: string; winner: Side | null }
export function fixPaperResults(rows: PaperRow[], outcomes: PaperOutcome[]) {
  const by = new Map(outcomes.map((o) => [o.matchId, o]));
  const list = rows.map((r) => {
    const o = by.get(r.matchId);
    const result: "won" | "lost" | "void" | "pending" = !o || o.status !== "finished" ? (o?.status === "canceled" || o?.status === "cancelled" ? "void" : "pending")
      : o.winner === null ? "void" : o.winner === r.side ? "won" : "lost";
    const profit = result === "won" ? r.stakeUsd / r.price - r.stakeUsd - r.feeUsd : result === "lost" ? -r.stakeUsd - r.feeUsd : 0;
    return { ...r, result, profit };
  });
  const settled = list.filter((x) => x.result === "won" || x.result === "lost");
  const staked = settled.reduce((t, x) => t + x.stakeUsd, 0);
  const profit = settled.reduce((t, x) => t + x.profit, 0);
  return {
    list,
    entries: list.length, settled: settled.length, won: settled.filter((x) => x.result === "won").length,
    hitRate: settled.length ? settled.filter((x) => x.result === "won").length / settled.length : null,
    avgPrice: settled.length ? settled.reduce((t, x) => t + x.price, 0) / settled.length : null,
    profit, roi: staked > 0 ? profit / staked : null,
  };
}
