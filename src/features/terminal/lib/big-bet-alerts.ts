/**
 * Windows / system notifications (owner 2026-11-25): only when the viewer turned them on in Ajustes, and only for
 * (1) a bet of US$ 1,000 or more, (2) an elite wallet (proven public profit) or (3) a new Polymarket account (<= 4
 * months), the last two from US$ 100 (nothing under US$ 100 is tracked). Pure selection and text; the hook shows them.
 */
import { NEW_ACCOUNT_MS, TRACK_MIN_USD, accountAge } from "@/lib/engine/match-bettors";

export const BIG_BET_NOTIFY_USD = 1_000;

export interface BigBetTrade {
  id: string; side: "BUY" | "SELL"; usd: number; price: number; outcome: string | null; wallet: string; alias?: string | null;
  market?: string | null; match?: string | null; matchId: string | null; prevUsd: number | null; totalUsd: number | null; ts: number;
  elite?: boolean; joinedAt?: number | null;
}

const money = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
const short = (w: string) => `${w.slice(0, 6)}…${w.slice(-4)}`;
export const isNewAccount = (t: BigBetTrade, now: number) => t.joinedAt != null && now - t.joinedAt <= NEW_ACCOUNT_MS;

/** Why this buy is worth a notice, or null. */
export function noticeReason(t: BigBetTrade, now: number): "elite" | "nova" | "grande" | null {
  if (t.side !== "BUY" || t.usd < TRACK_MIN_USD) return null;
  if (t.elite) return "elite";
  if (isNewAccount(t, now)) return "nova";
  return t.usd >= BIG_BET_NOTIFY_USD ? "grande" : null;
}

/**
 * Buys made after `since` (the page opening) that deserve a notice and were not shown yet, oldest first, at most 5 per
 * read. A wallet whose profile arrives on a later read still gets its notice (the check is by time, not first sight).
 */
export function bigBetsToNotify(trades: BigBetTrade[], notified: Set<string>, since: number, now: number): BigBetTrade[] {
  return trades.filter((t) => t.ts >= since && !notified.has(t.id) && noticeReason(t, now) !== null).sort((a, b) => a.ts - b.ts).slice(-5);
}

export function bigBetText(t: BigBetTrade, marketChip: string, now: number): { title: string; body: string } {
  const r = noticeReason(t, now);
  const who = r === "elite" ? "Carteira elite apostou" : r === "nova" ? "Conta nova apostou" : "Aposta de";
  const title = `${who} ${money(t.usd)} em ${t.outcome ?? "—"} a ${Math.round(t.price * 100)}¢`;
  const pos = t.prevUsd != null && t.totalUsd != null ? `Anterior no mercado: ${money(t.prevUsd)} · Total após compra: ${money(t.totalUsd)}` : null;
  const age = t.joinedAt != null && r === "nova" ? ` · conta de ${accountAge(t.joinedAt, now)}` : "";
  const body = [[t.match, marketChip].filter(Boolean).join(" · "), pos, `Carteira ${t.alias || short(t.wallet)}${age}`].filter(Boolean).join("\n");
  return { title, body };
}
