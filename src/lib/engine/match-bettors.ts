/**
 * "Quem está apostando" (dona 2026-11-23): every wallet observed in one match, what it holds and what it did.
 * Pure. Uses the same direction rule as the integrity index (`directionalFills`): buying a team's outcome or
 * selling the other team's is money toward that team. Facts only: tags describe behaviour, never intent.
 */
import { directionalFills, type IntegrityInput, type Side } from "./match-integrity";

export const BIG_USD = 1_000;
/** Owner 2026-11-25: only wallets and movements of US$ 100+ are tracked; smaller ones are ignored (they still count in
 * a tracked wallet's totals). The "compras altas repetidas" classification ended the same day. */
export const TRACK_MIN_USD = 100;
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

/**
 * Tags (owner 2026-11-25, "prefiro 5 contas realmente suspeitas do que 50 falsos positivos"):
 * - weak signals, shown but never enough on their own: nova, grande, contra_o_fluxo, saiu_antes_do_jogo, trocou_de_lado;
 * - strong signals, one per independent family (`STRONG_TAGS`): concentrada, nicho, timing, coordenada, mercado_especifico;
 * - verdicts: insider (3+ strong families and US$ 300+), marcada (by the owner), reincidente (history).
 */
export type BettorTag = "nova" | "grande" | "contra_o_fluxo" | "saiu_antes_do_jogo" | "trocou_de_lado" | "marcada" | "reincidente"
  | "concentrada" | "nicho" | "timing" | "coordenada" | "mercado_especifico" | "com_elite" | "perfil_elite" | "insider";
export const STRONG_TAGS = ["concentrada", "nicho", "timing", "coordenada", "mercado_especifico", "com_elite", "perfil_elite"] as const;
/** Similarity to the elite profile (0-100, cached candidates ranking) that counts as the "perfil_elite" family. */
export const ELITE_LIKE_MIN = 70;
/** Strong families needed (with the repeat-offender history counting as one more family) and the minimum money. */
export const INSIDER_MIN_FAMILIES = 3;
export const INSIDER_MIN_USD = 300;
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
  for (const t of known) {
    const m = marketById.get(t.conditionId);
    const team = m?.outcomeSide[t.outcomeIndex === 1 ? 1 : 0];
    if (!m || !team || !(t.price >= 0.03 && t.price <= 0.97)) continue;
    const usd = t.size * t.price;
    const w = per.get(t.wallet) ?? { A: 0, B: 0, netA: 0, netB: 0, peak: 0, fills: 0, first: t.ts, last: t.ts, markets: new Set<string>(), lastHolding: null, switched: false };
    const wasIn = w.netA + w.netB > 1;
    if (t.side === "BUY") {
      if (team === "A") w.netA += usd; else w.netB += usd;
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
  const strong = strongSignals(input, known, marketById);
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
    for (const t of strong.get(wallet) ?? []) tags.push(t);
    const families = (strong.get(wallet)?.length ?? 0) + (tags.includes("reincidente") ? 1 : 0);
    if (usd >= INSIDER_MIN_USD && families >= INSIDER_MIN_FAMILIES) tags.push("insider");
    return { wallet, toA: w.A, toB: w.B, usd, holding, netUsd: net, status, fills: w.fills, firstTs: w.first, lastTs: w.last, markets: [...w.markets], tags, joinedAt };
  }).filter((b) => b.usd >= TRACK_MIN_USD).sort((a, b) => b.usd - a.usd);
  return { bettors, events: events.filter((e) => e.usd >= TRACK_MIN_USD).sort((a, b) => b.ts - a.ts), leader };
}

/**
 * Suspicious (owner 2026-11-25): marked by the owner, a repeat offender, followed (her choice to be warned), or an
 * "insider" (3+ independent strong signals). Big money, a new account, a side switch or an early exit alone never are.
 */
export function isSuspicious(b: Bettor, followed: Set<string> = new Set()): boolean {
  return b.tags.includes("marcada") || b.tags.includes("reincidente") || b.tags.includes("insider") || followed.has(b.wallet.toLowerCase());
}

const PRE_WINDOW_MS = 60 * 60_000;
const COORD_WINDOW_MS = 10 * 60_000;
const nicheTier = (t: string | null | undefined) => !["s", "a", "b"].includes(String(t ?? "").toLowerCase());

/**
 * Strong, independent signals per wallet in one match (pure). Each family counts once:
 * - concentrada: US$ 500+ here from a wallet with at most 3 other CS markets in its tracked history (capital in few markets);
 * - nicho: a tier 3/4 or unknown match where the wallet alone put 20%+ of the pre-match money (small, low-liquidity market);
 * - timing: pre-match buys in the last hour whose side then rose 5+ cents before kickoff (it anticipated the move);
 * - coordenada: 2+ other wallets bought the same outcome within 10 min of its first entry, each with a similar size (0,5x-2x, US$ 200+);
 * - mercado_especifico: US$ 300+ pre-match in map / handicap / totals markets, at least half of its money in the match;
 * - com_elite (owner 2026-11-25, the elite list is the reference): bought the same outcome US$ 200+ within 10 min after a
 *   wallet of the hand-picked elite list did, without being on the list itself;
 * - perfil_elite: bets like the elite (similarity 70+ in the cached candidates ranking).
 */
export function strongSignals(input: IntegrityInput, known: IntegrityInput["trades"], marketById: Map<string, IntegrityInput["markets"][number]>): Map<string, BettorTag[]> {
  const K = input.kickoffMs;
  const usdOf = (t: { size: number; price: number }) => t.size * t.price;
  const valid = known.filter((t) => t.price >= 0.03 && t.price <= 0.97 && marketById.has(t.conditionId));
  const buys = valid.filter((t) => t.side === "BUY");
  const preBuys = buys.filter((t) => t.ts < K);
  const preTotal = preBuys.reduce((s, t) => s + usdOf(t), 0);
  const byWallet = new Map<string, typeof valid>();
  for (const t of valid) { const l = byWallet.get(t.wallet) ?? []; l.push(t); byWallet.set(t.wallet, l); }
  // Last pre-kickoff price of each outcome (for the timing signal).
  const lastPre = new Map<string, number>();
  for (const t of valid) if (t.ts < K) {
    const k = `${t.conditionId}|${t.outcomeIndex}`;
    lastPre.set(k, t.price); // traded price of that outcome
    lastPre.set(`${t.conditionId}|${1 - t.outcomeIndex}`, 1 - t.price);
  }
  const eliteSet = new Set((input.elite ?? []).map((x) => x.toLowerCase()));
  const eliteBuys = eliteSet.size ? buys.filter((t) => eliteSet.has(t.wallet.toLowerCase()) && usdOf(t) >= 100) : [];
  const out = new Map<string, BettorTag[]>();
  for (const [wallet, ts] of byWallet) {
    const tags: BettorTag[] = [];
    const myBuys = ts.filter((t) => t.side === "BUY");
    const total = myBuys.reduce((s, t) => s + usdOf(t), 0);
    const pre = myBuys.filter((t) => t.ts < K);
    const preUsd = pre.reduce((s, t) => s + usdOf(t), 0);
    const h = input.walletHistory?.[wallet];
    // fix-v9 (owner 2026-11-25, "105 insiders em 8 jogos"): concentrated = US$ 1.000+ from a wallet with no earlier match
    // in our data and, when known, a Polymarket account of up to 4 months.
    const joined = input.walletJoined?.[wallet] ?? input.walletJoined?.[wallet.toLowerCase()];
    if (total >= 1000 && h && h.priorMatches === 0 && (joined === undefined || K - joined <= 120 * 86_400_000)) tags.push("concentrada");
    if (nicheTier(input.tier) && preTotal > 0 && preUsd >= INSIDER_MIN_USD && preUsd / preTotal >= 0.2) tags.push("nicho");
    const late = pre.filter((t) => t.ts >= K - PRE_WINDOW_MS);
    const lateUsd = late.reduce((s, t) => s + usdOf(t), 0);
    if (lateUsd >= INSIDER_MIN_USD) {
      const rose = late.some((t) => { const p = lastPre.get(`${t.conditionId}|${t.outcomeIndex}`); return p !== undefined && p - t.price >= 0.05; });
      if (rose) tags.push("timing");
    }
    const first = myBuys.filter((t) => usdOf(t) >= 200).sort((a, b) => a.ts - b.ts)[0];
    if (first) {
      const size = usdOf(first);
      const others = new Set(buys.filter((t) => t.wallet !== wallet && t.conditionId === first.conditionId && t.outcomeIndex === first.outcomeIndex
        && Math.abs(t.ts - first.ts) <= COORD_WINDOW_MS && usdOf(t) >= 200 && usdOf(t) >= size * 0.5 && usdOf(t) <= size * 2).map((t) => t.wallet));
      // fix-v9: a small group (2-5 others of similar size), not a crowd (at most 8 wallets of US$ 200+ on that outcome in
      // the window) — in a Major everyone buys the favourite at the same time.
      const crowd = new Set(buys.filter((t) => t.conditionId === first.conditionId && t.outcomeIndex === first.outcomeIndex
        && Math.abs(t.ts - first.ts) <= COORD_WINDOW_MS && usdOf(t) >= 200).map((t) => t.wallet));
      if (others.size >= 2 && others.size <= 5 && crowd.size <= 8) tags.push("coordenada");
    }
    const specific = pre.filter((t) => marketById.get(t.conditionId)?.kind !== "series").reduce((s, t) => s + usdOf(t), 0);
    if (specific >= INSIDER_MIN_USD && total > 0 && specific / total >= 0.5) tags.push("mercado_especifico");
    const w = wallet.toLowerCase();
    if (!eliteSet.has(w)) {
      const followed = myBuys.some((t) => usdOf(t) >= 200 && eliteBuys.some((e) => e.conditionId === t.conditionId && e.outcomeIndex === t.outcomeIndex && t.ts >= e.ts && t.ts - e.ts <= COORD_WINDOW_MS));
      if (followed) tags.push("com_elite");
      if ((input.eliteLike?.[w] ?? 0) >= ELITE_LIKE_MIN) tags.push("perfil_elite");
    }
    if (tags.length) out.set(wallet, tags);
  }
  return out;
}

/**
 * Suspicion the wallet earned by its own behaviour in a match, from the tags stored with each event. Since 2026-11-25
 * (owner) only "marcada" or "insider" (3+ independent strong signals) count; the older combinations of big money with a side switch / early exit / a fresh wallet. "reincidente" and
 * "seguida" never count here, so a repeat offender does not grow its own history just by entering new matches.
 */
export function genuineSuspicion(tags: readonly string[]): boolean {
  const t = new Set(tags);
  return t.has("marcada") || t.has("insider");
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
