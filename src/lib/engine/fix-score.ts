/**
 * Índice de fix v2 (owner 2026-11-23: "como analisar quando uma partida é suspeita de fix"). Twelve red flags that
 * sports-integrity units watch on betting markets, each worth points with a plain-language reason:
 *   1. money on the underdog, 2. a big single bet, 3. new wallets betting big, 4. coordinated wallets,
 *   5. pre-match price move toward the money, 6. one-sided map/handicap money, 7. volume unusual for the tier,
 *   8. several wallets switching sides, 9. elite wallets (public Polymarket profit), 10. accounts created together,
 *   11. betting against the live score, 12. team history of suspicious matches.
 * Pure and deterministic. Display and alerting only: an indication, never proof, never a pick (R03/R04).
 * Settlement trades (97¢+/3¢-) are ignored everywhere.
 */
import { directionalFills, type IntegrityInput, type Side } from "./match-integrity";
import { matchBettors } from "./match-bettors";

export const FIX_MODEL_VERSION = "fix-v4";
export type FixLevel = "normal" | "atencao" | "suspeita" | "alta";
export interface FixReason { key: string; points: number; text: string }
export interface FixScore { version: string; score: number; level: FixLevel; side: Side | null; reasons: FixReason[]; totalUsd: number; openA: number | null }

/** Public Polymarket reputation of a wallet (Data API v2 leaderboard + user-stats), when known. */
export interface WalletIntel { username: string | null; pnl: number | null; volume: number | null; rankPnl: number | null; trades: number | null; joinedAt: number | null }
export interface FixContext {
  tier?: string | null;
  /** Reputation of the wallets of this match (lower-case address). */
  intel?: Map<string, WalletIntel>;
  /** Typical money of a match of the same tier (median of recent matches), when known. */
  baselineUsd?: number | null;
  /** Earlier matches of these teams (30 days) that reached "Suspeita" or "Suspeita alta". */
  teamHistory?: number;
}
/** Elite = clearly profitable track record on Polymarket. */
export function isElite(i: WalletIntel | undefined): boolean {
  return !!i && ((i.pnl ?? 0) >= 5_000 || ((i.rankPnl ?? Infinity) <= 2_000 && (i.pnl ?? 0) > 0));
}

export const FIX_LEVEL_LABEL: Record<FixLevel, string> = { normal: "Normal", atencao: "Atenção", suspeita: "Suspeita", alta: "Suspeita alta" };
export function fixLevel(score: number): FixLevel {
  return score >= 60 ? "alta" : score >= 40 ? "suspeita" : score >= 20 ? "atencao" : "normal";
}

const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };

export function fixScore(input: IntegrityInput, asOf: number, ctxOrTier: FixContext | string | null = null): FixScore {
  const ctx: FixContext = typeof ctxOrTier === "string" || ctxOrTier === null ? { tier: ctxOrTier } : ctxOrTier;
  const tier = ctx.tier ?? null;
  const name = (s: Side) => (s === "A" ? input.teamA : input.teamB);
  const fills = directionalFills(input, asOf).filter((f) => f.pA > 0.03 && f.pA < 0.97);
  const reasons: FixReason[] = [];
  const total = fills.reduce((t, f) => t + f.usd, 0);
  const A = fills.filter((f) => f.toward === "A").reduce((t, f) => t + f.usd, 0);
  const lead: Side | null = total > 0 ? (A >= total - A ? "A" : "B") : null;
  const share = lead ? (lead === "A" ? A : total - A) / total : 0;

  // 1. Money on the underdog: the side the market priced below 40% at the opening receives 60%+ of the money.
  const series = fills.filter((f) => f.kind === "series");
  const openA = median(series.slice(0, 5).map((f) => f.pA));
  const underdog: Side | null = openA === null ? null : openA < 0.4 ? "A" : openA > 0.6 ? "B" : null;
  if (lead && underdog === lead && share >= 0.6 && total >= 1_000) {
    const pts = share >= 0.75 ? 30 : 20;
    reasons.push({ key: "azarao", points: pts, text: `${Math.round(share * 100)}% do dinheiro (${usd(total * share)}) foi para ${name(lead)}, que o mercado dava como azarão (${Math.round((lead === "A" ? openA! : 1 - openA!) * 100)}% na abertura).` });
  }

  // 2. Big single bet: one wallet, one transaction.
  const bets = new Map<string, { usd: number; wallet: string; idx: number; cond: string; ts: number; price: number }>();
  for (const t of input.trades) {
    if (t.side !== "BUY" || t.ts > asOf || !(t.price > 0.03 && t.price < 0.97)) continue;
    const k = `${t.txHash ?? t.id}|${t.wallet}|${t.conditionId}|${t.outcomeIndex}`;
    const b = bets.get(k) ?? { usd: 0, wallet: t.wallet, idx: t.outcomeIndex, cond: t.conditionId, ts: t.ts, price: t.price };
    b.usd += t.size * t.price; bets.set(k, b);
  }
  const allBets = [...bets.values()];
  const top = allBets.reduce<typeof allBets[number] | null>((x, b) => (!x || b.usd > x.usd ? b : x), null);
  if (top && top.usd >= 2_000) {
    reasons.push({ key: "aposta_grande", points: top.usd >= 5_000 ? 25 : 15, text: `Uma carteira apostou ${usd(top.usd)} de uma vez só (${top.wallet.slice(0, 6)}…${top.wallet.slice(-4)}).` });
  }

  // 3. New accounts betting big on the money side. Real account age (Polymarket join date, < 14 days) when known;
  // the 7x "first seen" is not used (v4): the collector is recent, so almost every wallet looks new to it.
  const { bettors } = matchBettors(input, asOf);
  const freshBig = ctx.intel?.size ? bettors.filter((b) => {
    const j = ctx.intel!.get(b.wallet.toLowerCase())?.joinedAt;
    return j !== null && j !== undefined && asOf - j <= 14 * 86_400_000 && b.usd >= 500 && (!lead || b.holding === lead);
  }) : [];
  if (freshBig.length) {
    reasons.push({ key: "carteiras_novas", points: freshBig.length >= 3 ? 20 : 10, text: `${freshBig.length} conta(s) criada(s) na Polymarket há menos de 14 dias apostaram ${usd(freshBig.reduce((t, b) => t + b.usd, 0))}${lead ? ` em ${name(lead)}` : ""}.` });
  }

  // 4. Coordination (v4): before the match, 3+ wallets buying the same side (US$ 150+ each) within 5 minutes; during
  // the match only US$ 500+ each within 2 minutes (bursts of small bets after each round are normal live trading).
  const sideBuys = new Map<string, Side>();
  for (const f of fills) sideBuys.set(`${f.wallet}|${f.ts}`, f.toward);
  const tagged = allBets.map((b) => ({ ...b, toward: sideBuys.get(`${b.wallet}|${b.ts}`) ?? null })).filter((b) => b.toward);
  let cluster = 0, clusterSide: Side | null = null, clusterLive = false;
  for (const live of [false, true]) {
    const min = live ? 500 : 150, win = live ? 2 * 60_000 : 5 * 60_000;
    const big = tagged.filter((b) => b.usd >= min && (live ? b.ts >= input.kickoffMs : b.ts < input.kickoffMs)).sort((x, y) => x.ts - y.ts);
    for (let i = 0, j = 0; i < big.length; i++) {
      while (big[i]!.ts - big[j]!.ts > win) j++;
      for (const sd of ["A", "B"] as const) {
        const w = new Set(big.slice(j, i + 1).filter((b) => b.toward === sd).map((b) => b.wallet)).size;
        if (w > cluster) { cluster = w; clusterSide = sd; clusterLive = live; }
      }
    }
  }
  if (cluster >= 3 && clusterSide) {
    reasons.push({ key: "coordenacao", points: cluster >= 5 ? 25 : 15, text: clusterLive
      ? `${cluster} carteiras diferentes compraram ${name(clusterSide)} (US$ 500+ cada) em menos de 2 minutos durante o jogo.`
      : `${cluster} carteiras diferentes compraram ${name(clusterSide)} (US$ 150+ cada) em menos de 5 minutos antes do jogo.` });
  }

  // 5. Pre-match price move toward the money side in the 2 hours before kickoff.
  const preEnd = Math.min(asOf, input.kickoffMs);
  const before = median(series.filter((f) => f.ts <= preEnd - 2 * 3_600_000).slice(-5).map((f) => f.pA));
  const atStart = median(series.filter((f) => f.ts <= preEnd && f.ts > preEnd - 2 * 3_600_000).slice(-5).map((f) => f.pA));
  if (lead && before !== null && atStart !== null) {
    const move = (lead === "A" ? atStart - before : before - atStart) * 100;
    if (move >= 8) reasons.push({ key: "preco_pre_jogo", points: move >= 15 ? 20 : 10, text: `Nas 2 horas antes do jogo o preço de ${name(lead)} subiu ${Math.round(move)} pontos, junto com o dinheiro.` });
  }

  // 6. Map / handicap money: fixers often throw one map, not the series.
  const side = fills.filter((f) => f.kind === "map" || f.kind === "handicap");
  const byMarket = new Map<string, { label: string; A: number; B: number }>();
  for (const f of side) { const m = byMarket.get(f.conditionId) ?? { label: f.marketLabel, A: 0, B: 0 }; m[f.toward] += f.usd; byMarket.set(f.conditionId, m); }
  const oneSided = [...byMarket.values()].map((m) => ({ ...m, t: m.A + m.B, s: Math.max(m.A, m.B) / Math.max(1, m.A + m.B), lead: (m.A >= m.B ? "A" : "B") as Side }))
    .filter((m) => m.t >= 1_000 && m.s >= 0.75).sort((x, y) => y.t - x.t)[0];
  if (oneSided && oneSided.t >= 0.3 * Math.max(1, total)) {
    reasons.push({ key: "mapa", points: 10, text: `${oneSided.label}: ${Math.round(oneSided.s * 100)}% de ${usd(oneSided.t)} foi para ${name(oneSided.lead)}. Combinar um mapa é mais comum que a série.` });
  }

  // 8. Several wallets switched sides (v4): relative to the wallets of the match (flipping during a busy live match is
  // normal hedging): 5+ wallets with US$ 100+ and at least 20% of the holders.
  const switched = bettors.filter((b) => b.tags.includes("trocou_de_lado") && b.usd >= 100);
  const holders = Math.max(1, bettors.filter((b) => b.usd >= 100).length);
  if (switched.length >= 5 && switched.length / holders >= 0.2) {
    const toA = switched.filter((b) => b.holding === "A").length, toB = switched.filter((b) => b.holding === "B").length;
    const to: Side | null = toA === toB ? null : toA > toB ? "A" : "B";
    reasons.push({ key: "trocaram_de_lado", points: switched.length / holders >= 0.35 ? 20 : 10, text: `${switched.length} carteiras (${Math.round((switched.length / holders) * 100)}% das que apostaram US$ 100+) trocaram de lado${to ? `, a maioria para ${name(to)}` : ""}.` });
  }

  // 7. Volume unusual for the tier: 3x the typical match of the same tier (fixed US$ 20,000 in a low tier without a baseline).
  const base = ctx.baselineUsd ?? null;
  const lowTier = !tier || ["c", "d"].includes(tier.toLowerCase());
  if (base !== null && base > 0 ? total >= Math.max(5_000, 4 * base) : lowTier && total >= 20_000) {
    reasons.push({ key: "volume_tier", points: 10, text: base ? `${usd(total)} nesta partida, ${Math.round(total / base)}x o normal de um jogo do mesmo nível (${usd(base)}).` : `${usd(total)} num torneio de nível baixo (tier ${tier?.toUpperCase() ?? "?"}), bem acima do normal.` });
  }

  // 9. Elite wallets (proven profit on Polymarket) entering big on the money side.
  if (ctx.intel?.size) {
    const elite = bettors.filter((b) => b.usd >= 300 && (!lead || b.holding === lead) && isElite(ctx.intel!.get(b.wallet.toLowerCase())));
    if (elite.length) {
      const e0 = ctx.intel.get(elite[0]!.wallet.toLowerCase())!;
      reasons.push({ key: "elite", points: elite.length >= 2 ? 25 : 15, text: `${elite.length} carteira(s) elite (lucro comprovado na Polymarket) entraram com ${usd(elite.reduce((t, b) => t + b.usd, 0))}${lead ? ` em ${name(lead)}` : ""}, ex.: ${e0.username ?? elite[0]!.wallet.slice(0, 8)} com ${usd(e0.pnl ?? 0)} de lucro.` });
    }
    // 10. Accounts created together: 3+ accounts opened within 48 h of each other (last 30 days) on the same side.
    for (const sd of ["A", "B"] as const) {
      const joined = bettors.filter((b) => b.holding === sd && b.usd >= 100).map((b) => ctx.intel!.get(b.wallet.toLowerCase())?.joinedAt ?? null)
        .filter((j): j is number => j !== null && asOf - j <= 30 * 86_400_000).sort((x, y) => x - y);
      let best = 0;
      for (let i = 0, j = 0; i < joined.length; i++) { while (joined[i]! - joined[j]! > 48 * 3_600_000) j++; best = Math.max(best, i - j + 1); }
      if (best >= 3) { reasons.push({ key: "contas_juntas", points: best >= 5 ? 25 : 20, text: `${best} contas criadas com menos de 48 h de diferença (no último mês) apostaram em ${name(sd)}. Pode ser a mesma pessoa ou grupo.` }); break; }
    }
  }

  // 11. Betting against the live score: US$ 500+ bought at 15¢ or less during the match (a side the score says is losing).
  const longshots = allBets.filter((b) => b.ts >= input.kickoffMs && b.usd >= 500 && b.price <= 0.15);
  if (longshots.length) {
    const tot = longshots.reduce((t, b) => t + b.usd, 0);
    reasons.push({ key: "contra_placar", points: longshots.length >= 2 || tot >= 2_000 ? 20 : 15, text: `${longshots.length} aposta(s) somando ${usd(tot)} a 15¢ ou menos durante o jogo, num lado que o placar dava como perdido.` });
  }

  // 12. Team history: earlier matches of these teams that reached "Suspeita" in the last 30 days.
  if ((ctx.teamHistory ?? 0) > 0) {
    reasons.push({ key: "historico_time", points: ctx.teamHistory! >= 2 ? 15 : 10, text: `Um dos times já teve ${ctx.teamHistory} partida(s) com suspeita no último mês.` });
  }

  const score = Math.min(100, reasons.reduce((t, r) => t + r.points, 0));
  reasons.sort((x, y) => y.points - x.points);
  return { version: FIX_MODEL_VERSION, score, level: fixLevel(score), side: score > 0 ? lead : null, reasons, totalUsd: total, openA };
}
