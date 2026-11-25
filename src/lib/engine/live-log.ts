/**
 * Live Log of a match (owner 2026-11-25, "em tempo real usando milésimos"): one time-ordered list of what the 7x
 * observed during the game, from free authorized sources only (R52): the official Polymarket sports state (rounds,
 * maps), the CLOB book (odds moves), orders matched before the block and on-chain fills of US$ 100+. Every row keeps
 * the millisecond the 7x received it. No kills, bomb or economy: no free authorized source. Pure.
 */
export type LogKind = "placar" | "odds" | "dinheiro" | "carteira";
export interface LogRow {
  id: string;
  /** When the 7x received it (ms). */
  at: number;
  /** When the source says it happened (ms), when known (block time has 1 s resolution). */
  srcAt?: number | null;
  kind: LogKind;
  text: string;
  tone?: "a" | "b" | "up" | "down" | "warn" | "elite" | null;
  /** Set by `markBeforeScore`: the odds moved 5+ pp in the 10 s before the round that changed the score. */
  beforeScore?: boolean;
}

export const LOG_CAP = 500;
export const ODDS_MOVE_PP = 2;

/** "21:14:07.412" in the viewer's timezone. */
export function clockMs(at: number, tz: string): string {
  const d = new Date(at);
  const hms = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: tz });
  return `${hms}.${String(d.getUTCMilliseconds()).padStart(3, "0")}`;
}

/** Delay between the source time and the reception, "+0,84 s"; null without a source time. */
export function delayText(r: LogRow): string | null {
  if (r.srcAt == null || !Number.isFinite(r.srcAt)) return null;
  const s = (r.at - r.srcAt) / 1000;
  if (s < -5 || s > 3600) return null;
  return (s >= 0 ? "+" : "−") + Math.abs(s).toFixed(2).replace(".", ",") + " s";
}

/**
 * Odds move of team A's chance (0-1) since the last logged price: a row when it moved 2+ points. The caller keeps the
 * last logged price and replaces it only when a row is emitted, so slow drifts are logged once they add up.
 */
export function oddsMoveRow(last: { p: number; at: number } | null, next: { p: number; at: number }, teamA: string, teamB: string, minPp = ODDS_MOVE_PP): LogRow | null {
  if (!(next.p > 0 && next.p < 1) || !last) return null;
  const dpp = Math.round((next.p - last.p) * 1000) / 10;
  if (Math.abs(dpp) < minPp) return null;
  const up = dpp > 0;
  const fav = next.p >= 0.5 ? teamA : teamB;
  const flip = (last.p >= 0.5) !== (next.p >= 0.5);
  const secs = Math.max(0, Math.round((next.at - last.at) / 1000));
  return {
    id: `odds:${next.at}`, at: next.at, kind: "odds", tone: up ? "up" : "down",
    text: `${teamA} ${Math.round(last.p * 100)}% → ${Math.round(next.p * 100)}% (${up ? "+" : "−"}${Math.abs(dpp).toLocaleString("pt-BR")} pp em ${secs} s)${flip ? ` · ${fav} virou favorita` : ""}`,
  };
}

/**
 * Marks odds moves of 5+ pp in the 10 s BEFORE a round that changed the score ("odd andou antes do placar"). The
 * sports channel lags; `scoreLagMs` (measured delay of the score source) is discounted. An observation, never proof.
 */
export function markBeforeScore(rows: LogRow[], scoreLagMs = 0, windowMs = 10_000, minPp = 5): LogRow[] {
  const rounds = rows.filter((r) => r.kind === "placar" && /round/i.test(r.text)).map((r) => r.at - scoreLagMs);
  return rows.map((r) => {
    if (r.kind !== "odds") return r;
    const m = /\(([+−])([\d,]+) pp/.exec(r.text);
    const pp = m ? Number(m[2]!.replace(",", ".")) : 0;
    const before = pp >= minPp && rounds.some((t) => t > r.at && t - r.at <= windowMs);
    return before ? { ...r, beforeScore: true, tone: "warn" } : r;
  });
}

/** Newest first, no duplicates, at most `LOG_CAP` rows. */
export function mergeLog(...lists: LogRow[][]): LogRow[] {
  const by = new Map<string, LogRow>();
  for (const l of lists) for (const r of l) if (!by.has(r.id)) by.set(r.id, r);
  return [...by.values()].sort((a, b) => b.at - a.at || a.id.localeCompare(b.id)).slice(0, LOG_CAP);
}

const money = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");

/** A matched order seen on the CLOB channel before the block (no wallet yet). */
export function pendingRow(p: { id: string; at: number; usd: number; outcome: string; market: string; side: "BUY" | "SELL"; price: number }): LogRow {
  return { id: `pend:${p.id}`, at: p.at, kind: "dinheiro", tone: p.side === "BUY" ? "up" : "down",
    text: `${p.side === "BUY" ? "Compra" : "Venda"} de ${money(p.usd)} em ${p.outcome} a ${Math.round(p.price * 100)}¢ · ${p.market} (confirmando na blockchain…)` };
}

/** An on-chain fill of US$ 100+, with the wallet's role (elite, suspicious, candidate) and its position after it. */
export function tradeRow(t: { id: string; ts: number; receivedAt?: number | null; usd: number; outcome: string | null; side: "BUY" | "SELL"; price: number; wallet: string; alias?: string | null;
  market?: string | null; totalUsd?: number | null; role?: "elite" | "suspeita" | "candidata" | null }): LogRow {
  const who = t.alias || `${t.wallet.slice(0, 6)}…${t.wallet.slice(-4)}`;
  const tag = t.role === "elite" ? "👑 " : t.role === "suspeita" ? "🚨 " : t.role === "candidata" ? "⭐ " : "";
  return {
    id: `fill:${t.id}`, at: t.receivedAt ?? t.ts, srcAt: t.receivedAt ? t.ts : null, kind: t.role ? "carteira" : "dinheiro",
    tone: t.role === "elite" ? "elite" : t.role === "suspeita" ? "warn" : t.side === "BUY" ? "up" : "down",
    text: `${tag}${who} ${t.side === "BUY" ? "comprou" : "vendeu"} ${money(t.usd)} em ${t.outcome ?? "—"} a ${Math.round(t.price * 100)}¢${t.market ? ` · ${t.market}` : ""}${t.totalUsd != null ? ` · total ${money(t.totalUsd)}` : ""}`,
  };
}
