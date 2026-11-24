/**
 * "Quem está apostando" (dona 2026-11-23): every wallet observed in one match, what it holds and what it did.
 * Pure. Uses the same direction rule as the integrity index (`directionalFills`): buying a team's outcome or
 * selling the other team's is money toward that team. Facts only: tags describe behaviour, never intent.
 */
import { directionalFills, type IntegrityInput, type Side } from "./match-integrity";

export const BIG_USD = 1_000;
/** Owner 2026-11-23: buying several times with high values (US$ 150+ per transaction, 2 or more) is reported as suspicious. */
export const REPEAT_BIG_USD = 150;
export const REPEAT_BIG_COUNT = 2;
/** A wallet is "fresh" when the 7x first saw it at most this long before its first fill in this match (only when the
 * real join date is not available). */
export const FRESH_MS = 7 * 86_400_000;
/** Owner 2026-11-24: an account created on Polymarket in the last 4 months is a "conta nova". */
export const NEW_ACCOUNT_DAYS = 120;
export const NEW_ACCOUNT_MS = NEW_ACCOUNT_DAYS * 86_400_000;

/** Age of a Polymarket account in pt-BR ("hoje", "1 dia", "12 dias", "3 meses", "2 anos"). */
export function accountAge(joinedAt: number, now: number): string {
  const d = Math.max(0, Math.floor((now - joinedAt) / 86_400_000));
  if (d === 0) return "hoje";
  if (d < 60) return d === 1 ? "1 dia" : `${d} dias`;
  if (d < 730) return `${Math.floor(d / 30)} meses`;
  return `${Math.floor(d / 365)} anos`;
}

export type BettorTag = "nova" | "grande" | "contra_o_fluxo" | "saiu_antes_do_jogo" | "trocou_de_lado" | "marcada" | "compras_altas_repetidas" | "reincidente";
export interface BettorEvent { wallet: string; kind: "entrou" | "aumentou" | "saiu" | "trocou_de_lado"; side: Side; usd: number; ts: number; market: string }
export interface Bettor {
  wallet: string;
  toA: number;
  toB: number;
  usd: number;
  /** Net money still pointing to a side (buys toward it minus sells toward the other), 0 when exited. */
  holding: Side | null;
  netUsd: number;
  status: "comprando" | "saiu" | "dois_lados";
  fills: number;
  firstTs: number;
  lastTs: number;
  markets: string[];
  tags: BettorTag[];
  /** Polymarket join date (ms) when known. */
  joinedAt: number | null;
}

export function matchBettors(input: IntegrityInput, asOf: number, marked: Set<string> = new Set(), repeat: Set<string> = new Set()): { bettors: Bettor[]; events: BettorEvent[]; leader: Side | null } {
  const fills = directionalFills(input, asOf);
  // Direction of each raw fill: + toward its team when BUY, toward the other when SELL. For "holding" we track
  // net exposure per side: a BUY of team X adds to X; a SELL of team X's outcome removes from X.
  const marketById = new Map(input.markets.map((m) => [m.conditionId, m]));
  const known = input.trades.filter((t) => (t.receivedAt ?? t.ts) <= asOf && t.ts <= asOf).sort((a, b) => a.ts - b.ts);
  const per = new Map<string, { A: number; B: number; netA: number; netB: number; peak: number; fills: number; first: number; last: number; markets: Set<string>; lastHolding: Side | null; switched: boolean }>();
  const events: BettorEvent[] = [];
  // Buy money per wallet per transaction (one order fills against several makers: one buy, not several).
  const buysByTx = new Map<string, Map<string, number>>();
  for (const t of known) {
    const m = marketById.get(t.conditionId);
    const team = m?.outcomeSide[t.outcomeIndex === 1 ? 1 : 0];
    if (!m || !team || !(t.price >= 0.03 && t.price <= 0.97)) continue;
    const usd = t.size * t.price;
    const w = per.get(t.wallet) ?? { A: 0, B: 0, netA: 0, netB: 0, peak: 0, fills: 0, first: t.ts, last: t.ts, markets: new Set<string>(), lastHolding: null, switched: false };
    const wasIn = w.netA + w.netB > 1;
    if (t.side === "BUY") {
      if (team === "A") w.netA += usd; else w.netB += usd;
      const txs = buysByTx.get(t.wallet) ?? new Map<string, number>();
      const k = t.txHash ?? t.id;
      txs.set(k, (txs.get(k) ?? 0) + usd);
      buysByTx.set(t.wallet, txs);
    }
    else { if (team === "A") w.netA = Math.max(0, w.netA - usd); else w.netB = Math.max(0, w.netB - usd); }
    const toward: Side = t.side === "BUY" ? team : team === "A" ? "B" : "A";
    if (toward === "A") w.A += usd; else w.B += usd;
    w.fills++; w.last = t.ts; w.markets.add(m.label);
    const net = w.netA + w.netB;
    w.peak = Math.max(w.peak, net);
    const holding: Side | null = net <= Math.max(1, w.peak * 0.1) ? null : w.netA >= w.netB ? "A" : "B";
    if (!wasIn && t.side === "BUY") events.push({ wallet: t.wallet, kind: w.fills === 1 ? "entrou" : "aumentou", side: team, usd, ts: t.ts, market: m.label });
    else if (wasIn && t.side === "BUY") events.push({ wallet: t.wallet, kind: "aumentou", side: team, usd, ts: t.ts, market: m.label });
    if (wasIn && holding === null && w.peak >= 50) events.push({ wallet: t.wallet, kind: "saiu", side: w.lastHolding ?? team, usd, ts: t.ts, market: m.label });
    if (w.lastHolding && holding && holding !== w.lastHolding) { w.switched = true; events.push({ wallet: t.wallet, kind: "trocou_de_lado", side: holding, usd, ts: t.ts, market: m.label }); }
    if (holding) w.lastHolding = holding;
    per.set(t.wallet, w);
  }
  let A = 0, B = 0;
  for (const f of fills) { if (f.toward === "A") A += f.usd; else B += f.usd; }
  const leader: Side | null = A + B > 0 && Math.max(A, B) / (A + B) >= 0.6 ? (A >= B ? "A" : "B") : null;
  const bettors: Bettor[] = [...per.entries()].map(([wallet, w]) => {
    const net = w.netA + w.netB;
    const holding: Side | null = net <= Math.max(1, w.peak * 0.1) ? null : w.netA >= w.netB ? "A" : "B";
    const status: Bettor["status"] = holding === null ? "saiu" : w.netA > 1 && w.netB > 1 && Math.min(w.netA, w.netB) / Math.max(w.netA, w.netB) > 0.3 ? "dois_lados" : "comprando";
    const usd = w.A + w.B;
    const tags: BettorTag[] = [];
    const h = input.walletHistory?.[wallet];
    const joinedAt = input.walletJoined?.[wallet] ?? input.walletJoined?.[wallet.toLowerCase()] ?? null;
    // Real account age when the profile was read; the 7x "first seen" only without it.
    if (joinedAt !== null) { if (asOf - joinedAt <= NEW_ACCOUNT_MS) tags.push("nova"); }
    else if (!input.walletJoined && h && w.first - h.firstSeenMs <= FRESH_MS) tags.push("nova");
    if (usd >= BIG_USD) tags.push("grande");
    if (leader && holding && holding !== leader) tags.push("contra_o_fluxo");
    if (holding === null && w.last < input.kickoffMs && w.peak >= 50) tags.push("saiu_antes_do_jogo");
    if (w.switched) tags.push("trocou_de_lado");
    if (marked.has(wallet.toLowerCase())) tags.push("marcada");
    if (repeat.has(wallet.toLowerCase())) tags.push("reincidente");
    if ([...(buysByTx.get(wallet)?.values() ?? [])].filter((v) => v >= REPEAT_BIG_USD).length >= REPEAT_BIG_COUNT) tags.push("compras_altas_repetidas");
    return { wallet, toA: w.A, toB: w.B, usd, holding, netUsd: net, status, fills: w.fills, firstTs: w.first, lastTs: w.last, markets: [...w.markets], tags, joinedAt };
  }).sort((a, b) => b.usd - a.usd);
  return { bettors, events: events.sort((a, b) => b.ts - a.ts), leader };
}

/** Suspicious = marked by an admin, followed, or new-and-big, or switched side / left before kickoff with big money. */
export function isSuspicious(b: Bettor, followed: Set<string> = new Set()): boolean {
  if (b.tags.includes("marcada") || b.tags.includes("reincidente") || followed.has(b.wallet.toLowerCase())) return true;
  if (b.tags.includes("nova") && b.tags.includes("grande")) return true;
  if (b.tags.includes("compras_altas_repetidas")) return true;
  return b.tags.includes("grande") && (b.tags.includes("trocou_de_lado") || b.tags.includes("saiu_antes_do_jogo"));
}

/**
 * Suspicion the wallet earned by its own behaviour in a match (owner 2026-11-24), from the tags stored with each event:
 * marked, repeated high buys, or big money with a side switch / early exit / a fresh wallet. "reincidente" and
 * "seguida" never count here, so a repeat offender does not grow its own history just by entering new matches.
 */
export function genuineSuspicion(tags: readonly string[]): boolean {
  const t = new Set(tags);
  return t.has("marcada") || t.has("compras_altas_repetidas") || (t.has("grande") && (t.has("trocou_de_lado") || t.has("saiu_antes_do_jogo") || t.has("nova")));
}

/**
 * Repeat offenders: genuinely suspicious in 2+ matches, or in 1 match that reached "Suspeita alta" on the current fix
 * index ON the side the index pointed to (map match -> side; a null side or a Set entry accepts any side).
 */
export function repeatOffenders(events: { wallet: string; match_id: string; reasons: readonly string[]; side?: string | null }[], highFixMatches: Set<string> | Map<string, string | null>): Set<string> {
  const by = new Map<string, Set<string>>();
  const onHigh = new Set<string>();
  for (const e of events) {
    if (!genuineSuspicion(e.reasons ?? [])) continue;
    const w = e.wallet.toLowerCase();
    const s = by.get(w) ?? new Set<string>();
    s.add(e.match_id); by.set(w, s);
    const hi = highFixMatches instanceof Map ? highFixMatches.has(e.match_id) && (highFixMatches.get(e.match_id) == null || highFixMatches.get(e.match_id) === e.side) : highFixMatches.has(e.match_id);
    if (hi) onHigh.add(w);
  }
  const out = new Set<string>();
  for (const [w, ms] of by) if (ms.size >= 2 || onHigh.has(w)) out.add(w);
  return out;
}
