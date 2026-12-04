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
import { accountAge, matchBettors, NEW_ACCOUNT_DAYS, NEW_ACCOUNT_MS } from "./match-bettors";

// fix-v9 (owner 2026-11-25): stricter "coordenada" (small group, not a crowd) and "concentrada" (US$ 1.000+, no earlier match).
// fix-v10 (owner 2026-12-03, PGL Major G2 x Legacy marked "Suspeita"): tier S/1 needs 2 kinds of evidence for "Suspeita"
// and US$ 1.000+ per new account; tier 2-4 money far above normal together with suspicious wallets adds up; the profile
// of who bet (account age, number of bets, public profit) and one big wallet switching sides during the match count.
export const FIX_MODEL_VERSION = "fix-v10";
export type FixLevel = "normal" | "atencao" | "suspeita" | "alta";
/** Kind of evidence (v5): money alone never makes a suspicion; "alta" needs two kinds besides money. */
export type FixEvidence = "dinheiro" | "direcao" | "quem" | "historico" | "jogo";
export interface FixReason { key: string; points: number; text: string; evidence?: FixEvidence }
/** One step of the fixed line of reasoning (owner 2026-11-24: "uma linha de raciocínio que ele usa pra todo jogo"). */
export interface FixStep { n: number; title: string; verdict: "normal" | "sinal" | "atenuante" | "sem_dados"; text: string }
export interface FixScore { version: string; score: number; level: FixLevel; side: Side | null; reasons: FixReason[]; totalUsd: number; openA: number | null; steps?: FixStep[] }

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
  /** Official winner once the match is finished (step 5: did the game confirm the money?). */
  winner?: Side | null;
  /** The owner's hand-picked elite wallets (lower-case, owner 2026-11-25); the bot never picks elite on its own. */
  elite?: Set<string>;
}

/** Tier S/A markets are deep: big money and big single bets are normal there (v5 scales every money threshold). */
export function tierFactor(tier: string | null | undefined): number {
  const t = (tier ?? "").toLowerCase();
  return t === "s" || t === "a" ? 5 : t === "b" ? 2.5 : 1;
}
export const isTopTier = (tier: string | null | undefined) => ["s", "a"].includes((tier ?? "").toLowerCase());
const TIER_LABEL = (tier: string | null | undefined) => { const t = (tier ?? "").toLowerCase(); return t === "s" ? "tier S" : t === "a" ? "tier 1" : t === "b" ? "tier 2" : t === "c" ? "tier 3" : t === "d" ? "tier 4" : "tier desconhecido"; };

export const FIX_LEVEL_LABEL: Record<FixLevel, string> = { normal: "Normal", atencao: "Atenção", suspeita: "Suspeita", alta: "Suspeita alta" };
export function fixLevel(score: number): FixLevel {
  return score >= 60 ? "alta" : score >= 40 ? "suspeita" : score >= 20 ? "atencao" : "normal";
}

const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };

export function fixScore(input: IntegrityInput, asOf: number, ctxOrTier: FixContext | string | null = null): FixScore {
  const ctx: FixContext = typeof ctxOrTier === "string" || ctxOrTier === null ? { tier: ctxOrTier } : ctxOrTier;
  const tier = ctx.tier ?? null;
  const k = tierFactor(tier);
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
  if (lead && underdog === lead && share >= 0.6 && total >= 1_000 * k) {
    const pts = share >= 0.75 ? 30 : 20;
    reasons.push({ key: "azarao", evidence: "direcao", points: pts, text: `${Math.round(share * 100)}% do dinheiro (${usd(total * share)}) foi para ${name(lead)}, que o mercado dava como azarão (${Math.round((lead === "A" ? openA! : 1 - openA!) * 100)}% na abertura).` });
  }

  // 1b. (v7, owner 2026-11-24) A balanced opening (40-60%) but the money placed BEFORE the match went one way. Live
  // money is left out: buying the side the score already favours is normal. Map / handicap markets count too.
  const preFills = fills.filter((f) => f.ts < input.kickoffMs);
  const preTotal = preFills.reduce((t, f) => t + f.usd, 0);
  const preA = preFills.filter((f) => f.toward === "A").reduce((t, f) => t + f.usd, 0);
  const preLead: Side | null = preTotal > 0 ? (preA >= preTotal - preA ? "A" : "B") : null;
  const preShare = preLead ? (preLead === "A" ? preA : preTotal - preA) / preTotal : 0;
  // Breadth: 3+ wallets on that side, and still one-sided without its biggest wallet (one whale is "aposta grande").
  const preByWallet = new Map<string, number>();
  for (const f of preFills) if (f.toward === preLead) preByWallet.set(f.wallet, (preByWallet.get(f.wallet) ?? 0) + f.usd);
  const preTop = Math.max(0, ...preByWallet.values());
  const preLeadUsd = preTotal * preShare;
  const shareWithoutTop = preTotal - preTop > 0 ? (preLeadUsd - preTop) / (preTotal - preTop) : 0;
  const balancedOneSided = openA !== null && underdog === null && preLead !== null && preShare >= 0.75 && preTotal >= 500 * k
    && preByWallet.size >= 3 && shareWithoutTop >= 0.65;
  if (balancedOneSided) {
    reasons.push({ key: "desequilibrio_pre", evidence: "direcao", points: preShare >= 0.85 ? 25 : 20,
      text: `Jogo parelho na abertura (${input.teamA} ${Math.round(openA! * 100)}% × ${Math.round((1 - openA!) * 100)}% ${input.teamB}), mas ${Math.round(preShare * 100)}% do dinheiro apostado antes do jogo (${usd(preTotal * preShare)} de ${usd(preTotal)}) foi para ${name(preLead!)}.` });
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
  if (top && top.usd >= 2_000 * k) {
    reasons.push({ key: "aposta_grande", evidence: "dinheiro", points: top.usd >= 5_000 * k ? 20 : 10, text: `Uma carteira apostou ${usd(top.usd)} de uma vez só (${top.wallet.slice(0, 6)}…${top.wallet.slice(-4)}).` });
  }

  // 3. New accounts betting on the money side (v6, owner 2026-11-24): real Polymarket account age up to 4 months,
  // US$ 200+; the 7x "first seen" is never used here (the collector is recent, every wallet looks new to it).
  const { bettors, events } = matchBettors(input, asOf);
  const joinedOf = (w: string) => ctx.intel?.get(w.toLowerCase())?.joinedAt ?? input.walletJoined?.[w.toLowerCase()] ?? input.walletJoined?.[w] ?? null;
  const ageOf = (w: string) => { const j = joinedOf(w); return j !== null ? `, conta de ${accountAge(j, asOf)}` : ""; };
  const freshBig = bettors.map((b) => ({ b, j: joinedOf(b.wallet) }))
    .filter(({ b, j }) => j !== null && asOf - j <= NEW_ACCOUNT_MS && b.usd >= (isTopTier(tier) ? 1_000 : 200) && (!lead || b.holding === lead))
    .sort((x, y) => y.b.usd - x.b.usd);
  if (freshBig.length) {
    const veryNew = freshBig.filter(({ j }) => asOf - j! <= 14 * 86_400_000).length;
    const ages = freshBig.slice(0, 4).map(({ b, j }) => `${usd(b.usd)} de conta com ${accountAge(j!, asOf)}`).join(", ");
    reasons.push({ key: "carteiras_novas", evidence: "quem", points: freshBig.length >= 3 || veryNew >= 2 ? 20 : 10,
      text: `${freshBig.length} conta(s) nova(s) (criadas na Polymarket há até 4 meses) apostaram ${usd(freshBig.reduce((t, x) => t + x.b.usd, 0))}${lead ? ` em ${name(lead)}` : ""}: ${ages}${freshBig.length > 4 ? "…" : ""}.` });
  }

  // 4. Coordination (v4): before the match, 3+ wallets buying the same side (US$ 150+ each) within 5 minutes; during
  // the match only US$ 500+ each within 2 minutes (bursts of small bets after each round are normal live trading).
  const sideBuys = new Map<string, Side>();
  for (const f of fills) sideBuys.set(`${f.wallet}|${f.ts}`, f.toward);
  const tagged = allBets.map((b) => ({ ...b, toward: sideBuys.get(`${b.wallet}|${b.ts}`) ?? null })).filter((b) => b.toward);
  let cluster = 0, clusterSide: Side | null = null, clusterLive = false;
  for (const live of [false, true]) {
    const min = (live ? 500 : 150) * k, win = live ? 2 * 60_000 : 5 * 60_000;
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
    reasons.push({ key: "coordenacao", evidence: "quem", points: cluster >= 5 ? 25 : 15, text: clusterLive
      ? `${cluster} carteiras diferentes compraram ${name(clusterSide)} (${usd(500 * k)}+ cada) em menos de 2 minutos durante o jogo.`
      : `${cluster} carteiras diferentes compraram ${name(clusterSide)} (${usd(150 * k)}+ cada) em menos de 5 minutos antes do jogo.` });
  }

  // 5. Pre-match price move toward the money side in the 2 hours before kickoff.
  const preEnd = Math.min(asOf, input.kickoffMs);
  const before = median(series.filter((f) => f.ts <= preEnd - 2 * 3_600_000).slice(-5).map((f) => f.pA));
  const atStart = median(series.filter((f) => f.ts <= preEnd && f.ts > preEnd - 2 * 3_600_000).slice(-5).map((f) => f.pA));
  if (lead && before !== null && atStart !== null) {
    const move = (lead === "A" ? atStart - before : before - atStart) * 100;
    if (move >= 8) reasons.push({ key: "preco_pre_jogo", evidence: "direcao", points: move >= 15 ? 20 : 10, text: `Nas 2 horas antes do jogo o preço de ${name(lead)} subiu ${Math.round(move)} pontos, junto com o dinheiro.` });
  }

  // 6. Map / handicap money: fixers often throw one map, not the series.
  const side = fills.filter((f) => f.kind === "map" || f.kind === "handicap");
  const byMarket = new Map<string, { label: string; A: number; B: number }>();
  for (const f of side) { const m = byMarket.get(f.conditionId) ?? { label: f.marketLabel, A: 0, B: 0 }; m[f.toward] += f.usd; byMarket.set(f.conditionId, m); }
  const oneSided = [...byMarket.values()].map((m) => ({ ...m, t: m.A + m.B, s: Math.max(m.A, m.B) / Math.max(1, m.A + m.B), lead: (m.A >= m.B ? "A" : "B") as Side }))
    .filter((m) => m.t >= 1_000 * k && m.s >= 0.75).sort((x, y) => y.t - x.t)[0];
  if (oneSided && oneSided.t >= 0.3 * Math.max(1, total)) {
    reasons.push({ key: "mapa", evidence: "direcao", points: 10, text: `${oneSided.label}: ${Math.round(oneSided.s * 100)}% de ${usd(oneSided.t)} foi para ${name(oneSided.lead)}. Combinar um mapa é mais comum que a série.` });
  }

  // 8. Several wallets switched sides (v4): relative to the wallets of the match (flipping during a busy live match is
  // normal hedging): 5+ wallets with US$ 100+ and at least 20% of the holders.
  const switched = bettors.filter((b) => b.tags.includes("trocou_de_lado") && b.usd >= 100);
  const holders = Math.max(1, bettors.filter((b) => b.usd >= 100).length);
  if (switched.length >= 5 && switched.length / holders >= 0.2) {
    const toA = switched.filter((b) => b.holding === "A").length, toB = switched.filter((b) => b.holding === "B").length;
    const to: Side | null = toA === toB ? null : toA > toB ? "A" : "B";
    reasons.push({ key: "trocaram_de_lado", evidence: "quem", points: switched.length / holders >= 0.35 ? 20 : 10, text: `${switched.length} carteiras (${Math.round((switched.length / holders) * 100)}% das que apostaram US$ 100+) trocaram de lado${to ? `, a maioria para ${name(to)}` : ""}.` });
  }

  // 8b. (fix-v10) One big wallet sold its side and switched to the other DURING the match (hedging after a lost map is
  // normal for small money, so US$ 1.000+ per wallet, US$ 5.000+ in tier S/1).
  const liveFlips = new Map<string, Side>();
  for (const e of events) if (e.kind === "trocou_de_lado" && e.ts >= input.kickoffMs && !liveFlips.has(e.wallet)) liveFlips.set(e.wallet, e.side);
  const flippers = bettors.filter((b) => liveFlips.has(b.wallet) && b.holding === liveFlips.get(b.wallet) && b.usd >= 1_000 * k);
  if (flippers.length) {
    const fresh = flippers.some((b) => { const j = joinedOf(b.wallet); return j !== null && asOf - j <= NEW_ACCOUNT_MS; });
    const won = ctx.winner ? flippers.some((b) => b.holding === ctx.winner) : false;
    const list = flippers.slice(0, 3).map((b) => `${short(b.wallet)} (${usd(b.usd)}, foi para ${name(b.holding!)}${ageOf(b.wallet)})`).join(", ");
    reasons.push({ key: "virou_no_jogo", evidence: "direcao", points: fresh || won || flippers.length >= 2 ? 20 : 15,
      text: `${flippers.length} carteira(s) grande(s) venderam e trocaram de lado no meio do jogo: ${list}${won ? "; o lado para onde viraram venceu" : ""}.` });
  }

  // 7. Volume unusual for the tier: 4x the typical match of the same tier; without a baseline a fixed US$ 20.000 in tier
  // 3/4 (or unknown) and US$ 50.000 in tier 2. Twice that is worth more (fix-v10).
  const base = ctx.baselineUsd ?? null;
  const lowTier = !tier || ["c", "d"].includes(tier.toLowerCase());
  const fixedLimit = lowTier ? 20_000 : (tier ?? "").toLowerCase() === "b" ? 50_000 : null;
  const volLimit = base !== null && base > 0 ? Math.max(5_000, 4 * base) : fixedLimit;
  const volHit = volLimit !== null && total >= volLimit;
  if (volHit) {
    reasons.push({ key: "volume_tier", evidence: "dinheiro", points: total >= 2 * volLimit! ? 20 : 10, text: base ? `${usd(total)} nesta partida, ${Math.round(total / base)}x o normal de um jogo do mesmo nível (${usd(base)}).` : `${usd(total)} num torneio de ${TIER_LABEL(tier)}, bem acima do normal para esse nível.` });
  }

  // 9. Elite wallets (v8, owner 2026-11-25: only the ones she marked by hand) entering big on the money side LOWER the
  // suspicion: a professional she trusts betting on public information is not a fix.
  if (ctx.elite?.size) {
    const elite = bettors.filter((b) => b.usd >= 300 && (!lead || b.holding === lead) && ctx.elite!.has(b.wallet.toLowerCase()));
    const leadUsd = lead ? (lead === "A" ? A : total - A) : 0;
    const eliteUsd = elite.reduce((t, b) => t + b.usd, 0);
    if (elite.length && leadUsd > 0 && eliteUsd / leadUsd >= 0.3) {
      const e0 = ctx.intel?.get(elite[0]!.wallet.toLowerCase());
      reasons.push({ key: "elite", points: eliteUsd / leadUsd >= 0.5 ? -20 : -10, text: `${Math.round((eliteUsd / leadUsd) * 100)}% do dinheiro${lead ? ` em ${name(lead)}` : ""} veio de carteira(s) elite 👑 escolhida(s) pela dona (ex.: ${e0?.username ?? elite[0]!.wallet.slice(0, 8)}). Apostador profissional usa informação pública; isso diminui a suspeita.` });
    }
  }
  if (ctx.intel?.size) {
    // 10. Accounts created together: 3+ accounts opened within 48 h of each other (last 30 days) on the same side.
    for (const sd of ["A", "B"] as const) {
      const joined = bettors.filter((b) => b.holding === sd && b.usd >= 100).map((b) => ctx.intel!.get(b.wallet.toLowerCase())?.joinedAt ?? null)
        .filter((j): j is number => j !== null && asOf - j <= 30 * 86_400_000).sort((x, y) => x - y);
      let best = 0;
      for (let i = 0, j = 0; i < joined.length; i++) { while (joined[i]! - joined[j]! > 48 * 3_600_000) j++; best = Math.max(best, i - j + 1); }
      if (best >= 3) { reasons.push({ key: "contas_juntas", evidence: "quem", points: best >= 5 ? 25 : 20, text: `${best} contas criadas com menos de 48 h de diferença (no último mês) apostaram em ${name(sd)}. Pode ser a mesma pessoa ou grupo.` }); break; }
    }
  }

  // 11. Betting against the live score: US$ 500+ bought at 15¢ or less during the match (a side the score says is losing).
  const longshots = allBets.filter((b) => b.ts >= input.kickoffMs && b.usd >= 500 * k && b.price <= 0.15);
  if (longshots.length) {
    const tot = longshots.reduce((t, b) => t + b.usd, 0);
    reasons.push({ key: "contra_placar", evidence: "direcao", points: longshots.length >= 2 || tot >= 2_000 ? 20 : 15, text: `${longshots.length} aposta(s) somando ${usd(tot)} a 15¢ ou menos durante o jogo, num lado que o placar dava como perdido.` });
  }

  // 13. (fix-v10) Profile of who put the money on the leading side, from the public Polymarket profile: a throwaway
  // account (up to 30 days and 20 bets) or a new account (up to 4 months) with a big profit over few bets raises the
  // suspicion; an old, active and profitable bettor (1 year+, 300+ bets) carrying the money lowers it.
  if (ctx.intel?.size && lead) {
    const leadUsd = lead === "A" ? A : total - A;
    const flagged: string[] = [];
    let proUsd = 0; const pros: string[] = [];
    for (const b of bettors) {
      if (b.holding !== lead) continue;
      const it = ctx.intel.get(b.wallet.toLowerCase());
      if (!it || it.joinedAt === null) continue;
      const days = (asOf - it.joinedAt) / 86_400_000;
      const bets = it.trades, pnl = it.pnl;
      if (b.usd >= 500 * k) {
        const throwaway = days <= 30 && bets !== null && bets <= 20;
        const luckyNew = days <= NEW_ACCOUNT_DAYS && pnl !== null && pnl >= 5_000 && (bets ?? 0) <= 200;
        if (throwaway || luckyNew) flagged.push(`${short(b.wallet)}: ${usd(b.usd)} em ${name(lead)}, ${profile(it, asOf)}${throwaway ? " (conta de uso único)" : " (conta nova que já lucrou muito com poucas apostas)"}`);
      }
      if (b.usd >= 300 && !ctx.elite?.has(b.wallet.toLowerCase()) && days >= 365 && (bets ?? 0) >= 300 && (pnl ?? 0) > 0) { proUsd += b.usd; pros.push(it.username ?? short(b.wallet)); }
    }
    if (flagged.length) reasons.push({ key: "perfil_suspeito", evidence: "quem", points: flagged.length >= 2 ? 20 : 15, text: `Quem apostou: ${flagged.slice(0, 3).join("; ")}.` });
    if (leadUsd > 0 && proUsd / leadUsd >= 0.3) {
      reasons.push({ key: "apostador_antigo", points: proUsd / leadUsd >= 0.5 ? -15 : -10, text: `${Math.round((proUsd / leadUsd) * 100)}% do dinheiro em ${name(lead)} veio de apostador(es) antigo(s), ativo(s) e lucrativo(s) na Polymarket (ex.: ${pros[0]}). Isso diminui a suspeita.` });
    }
  }

  // 12. Team history: earlier matches of these teams that reached "Suspeita" in the last 30 days.
  if ((ctx.teamHistory ?? 0) > 0) {
    reasons.push({ key: "historico_time", evidence: "historico", points: ctx.teamHistory! >= 2 ? 15 : 10, text: `Um dos times já teve ${ctx.teamHistory} partida(s) com suspeita no último mês.` });
  }

  // 5 (step). Did the game confirm the money? The money side, an underdog at the opening, won the series.
  if (ctx.winner && balancedOneSided && ctx.winner === preLead && !(lead && underdog === lead)) {
    reasons.push({ key: "jogo_confirmou", evidence: "jogo", points: 15, text: `${name(preLead!)}, lado de ${Math.round(preShare * 100)}% do dinheiro de antes do jogo num confronto parelho, venceu a série.` });
  }
  if (ctx.winner && lead && underdog === lead && ctx.winner === lead && share >= 0.6) {
    reasons.push({ key: "jogo_confirmou", evidence: "jogo", points: 10, text: `${name(lead)}, azarão na abertura e lado do dinheiro, venceu a série.` });
  }

  // 14. (fix-v10) Tier 2/3/4: money far above normal for the level AND wallets with a suspicious profile on the match.
  if (volHit && !isTopTier(tier) && reasons.some((r) => r.evidence === "quem" && r.points > 0)) {
    reasons.push({ key: "volume_e_carteiras", evidence: "dinheiro", points: 10, text: `Num jogo de ${TIER_LABEL(tier)} esse dinheiro não é comum, e parte dele veio de carteiras com sinal de suspeita.` });
  }

  const raw = Math.max(0, Math.min(100, reasons.reduce((t, r) => t + r.points, 0)));
  // v5 gate: money alone (size/volume) never passes "Atenção"; "Suspeita" needs one kind of evidence besides money and
  // "Suspeita alta" two kinds (three in tier S/1, where deep markets make every signal noisier). fix-v10: in tier S/1
  // "Suspeita" needs two kinds too (new accounts and crowds at kickoff are normal in a Major).
  const kinds = new Set(reasons.filter((r) => r.points > 0 && r.evidence && r.evidence !== "dinheiro").map((r) => r.evidence));
  const need = isTopTier(tier) ? 3 : 2;
  const needSuspect = isTopTier(tier) ? 2 : 1;
  let level = fixLevel(raw);
  let capNote: string | null = null;
  if (kinds.size === 0 && level !== "normal") { level = "atencao"; capNote = "só há sinal de dinheiro: dinheiro grande sozinho não é evidência de fix"; }
  else if ((level === "suspeita" || level === "alta") && kinds.size < needSuspect) { level = "atencao"; capNote = `"Suspeita" exige ${needSuspect} tipos de evidência diferentes num jogo de ${TIER_LABEL(tier)}; há ${kinds.size}`; }
  else if (level === "alta" && kinds.size < need) { level = "suspeita"; capNote = `"Suspeita alta" exige ${need} tipos de evidência diferentes${isTopTier(tier) ? " num jogo deste nível" : ""}; há ${kinds.size}`; }
  const cap = level === "normal" ? 19 : level === "atencao" ? 39 : level === "suspeita" ? 59 : 100;
  const score = Math.min(raw, cap);
  reasons.sort((x, y) => y.points - x.points);
  const biggest = lead ? bettors.filter((b) => b.holding === lead).sort((x, y) => y.usd - x.usd)[0] : undefined;
  const bigIntel = biggest ? ctx.intel?.get(biggest.wallet.toLowerCase()) : undefined;
  const who = biggest && bigIntel ? `Maior apostador em ${name(lead!)}: ${bigIntel.username ?? short(biggest.wallet)} com ${usd(biggest.usd)}, ${profile(bigIntel, asOf)}${biggest.tags.includes("trocou_de_lado") ? ", trocou de lado nesta partida" : ""}.` : null;
  const steps = fixSteps({ reasons, tier, k, total, base: ctx.baselineUsd ?? null, lead, underdog, openA, name, finished: ctx.winner !== undefined && ctx.winner !== null, level, kinds: kinds.size, need, capNote, who });
  return { version: FIX_MODEL_VERSION, score, level, side: score > 0 ? lead : null, reasons, totalUsd: total, openA, steps };
}

const STEP_KEYS: Record<number, string[]> = { 2: ["aposta_grande", "volume_tier", "volume_e_carteiras"], 3: ["carteiras_novas", "perfil_suspeito", "coordenacao", "contas_juntas", "trocaram_de_lado", "elite", "apostador_antigo"], 4: ["azarao", "desequilibrio_pre", "preco_pre_jogo", "mapa", "virou_no_jogo", "contra_placar"], 5: ["jogo_confirmou", "historico_time"] };

const short = (w: string) => `${w.slice(0, 6)}…${w.slice(-4)}`;
/** "conta de 50 dias, 12 apostas, lucro US$ 3.400" from the public Polymarket profile. */
function profile(it: WalletIntel, now: number): string {
  const parts = [it.joinedAt !== null ? `conta de ${accountAge(it.joinedAt, now)}` : "idade da conta desconhecida"];
  if (it.trades !== null) parts.push(`${Math.round(it.trades).toLocaleString("pt-BR")} apostas na Polymarket`);
  if (it.pnl !== null) parts.push(`${it.pnl >= 0 ? "lucro" : "prejuízo"} de ${usd(Math.abs(it.pnl))}`);
  return parts.join(", ");
}

/** The same six steps for every match, each with what it found (owner 2026-11-24). */
function fixSteps(a: { reasons: FixReason[]; tier: string | null; k: number; total: number; base: number | null; lead: Side | null; underdog: Side | null; openA: number | null; name: (s: Side) => string; finished: boolean; level: FixLevel; kinds: number; need: number; capNote: string | null; who: string | null }): FixStep[] {
  const pick = (n: number) => a.reasons.filter((r) => STEP_KEYS[n]!.includes(r.key));
  const verdictOf = (rs: FixReason[]): FixStep["verdict"] => (rs.some((r) => r.points > 0) ? "sinal" : rs.some((r) => r.points < 0) ? "atenuante" : "normal");
  const fav = a.openA === null ? "favorito ainda sem preço de abertura" : a.underdog === null ? "jogo equilibrado na abertura" : `favorito na abertura: ${a.name(a.underdog === "A" ? "B" : "A")} (${Math.round((a.underdog === "A" ? 1 - a.openA : a.openA) * 100)}%)`;
  const steps: FixStep[] = [
    { n: 1, title: "Contexto", verdict: "normal", text: `${TIER_LABEL(a.tier)}; ${fav}; ${a.base ? `um jogo deste nível costuma movimentar ${usd(a.base)}` : "ainda sem média do nível"}. Limites de dinheiro ajustados ${a.k > 1 ? `${a.k}x para cima` : "para o nível"}.` },
  ];
  const s2 = pick(2);
  steps.push({ n: 2, title: "O dinheiro é anormal para este nível?", verdict: verdictOf(s2), text: s2.length ? s2.map((r) => r.text).join(" ") : `${usd(a.total)} no jogo${a.base ? ` (${(a.total / a.base).toFixed(1).replace(".", ",")}x o normal)` : ""}: dentro do esperado para o nível.` });
  const s3 = pick(3);
  steps.push({ n: 3, title: "Quem apostou?", verdict: verdictOf(s3), text: (s3.length ? s3.map((r) => r.text).join(" ") : "Nenhuma conta nova (até 4 meses na Polymarket), grupo coordenado ou troca de lado em massa entre quem apostou.") + (a.who ? ` ${a.who}` : "") });
  const s4 = pick(4);
  steps.push({ n: 4, title: "Quando e como?", verdict: verdictOf(s4), text: s4.length ? s4.map((r) => r.text).join(" ") : `Dinheiro${a.lead ? ` mais em ${a.name(a.lead)}` : ""} sem aposta pesada no azarão, sem preço andando antes do jogo e sem compra contra o placar.` });
  const s5 = pick(5);
  steps.push({ n: 5, title: "O jogo confirmou?", verdict: s5.length ? verdictOf(s5) : a.finished ? "normal" : "sem_dados", text: s5.length ? s5.map((r) => r.text).join(" ") : a.finished ? "O resultado não favoreceu um azarão carregado de dinheiro." : "Jogo ainda sem resultado oficial." });
  const label = FIX_LEVEL_LABEL[a.level];
  steps.push({ n: 6, title: "Veredito", verdict: a.level === "normal" ? "normal" : "sinal", text: `${label}: ${a.kinds} tipo(s) de evidência além do dinheiro (precisa de ${a.need} para "Suspeita alta").${a.capNote ? ` Limitado porque ${a.capNote}.` : ""} É um indício para investigar, nunca prova nem probabilidade de fix.` });
  return steps;
}
