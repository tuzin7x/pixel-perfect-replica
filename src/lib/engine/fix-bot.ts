/**
 * Bot pick of the fix monitor (owner 2026-11-25, "o bot analisa todas as partidas ao vivo e manda um alerta para betar,
 * conta como palpite dele, ROI com unidade de US$ 100, com o porquê e a análise no final"). Rule `fix-bot-v1`, fixed
 * before any result: the first time a match reaches "Suspeita alta" (pre-match or live), one unit of US$ 100 on the
 * money side of the series market at the last observed price of that side + 1¢, Polymarket taker fee, only at odd
 * 1,30 or more (the side at 77¢ or less: a decided match is not a pick). Paper ledger
 * only (`fix_paper_entries`, append-only): never a real order. Pure.
 */
import type { IntegrityInput, IntegrityTrade, Side } from "./match-integrity";
import { fixFeeUsd } from "./fix-paper";

// Owner 2026-11-25 (before any pick was recorded): odd 1,09 "é irrelevante" — no entry below odd 1,30 (price above 77¢).
// Owner 2026-11-25 (still before any pick): a bank of US$ 100 per match — entry US$ 50, one reinforcement of US$ 50 when
// the game confirms, or sell everything when it turns (bot-brain.ts, bot_moves).
export const FIX_BOT = { version: "fix-bot-v1", stakeUsd: 50, addUsd: 50, bankUsd: 100, slippage: 0.01, maxPrice: 0.77, minOdd: 1.3 } as const;
const WINDOW_MS = 6 * 3_600_000;

/** Team the trade bets on (BUY of a team outcome = that team; SELL = the other one), null for non-team outcomes. */
function directionOf(input: IntegrityInput, t: IntegrityTrade): Side | null {
  const m = input.markets.find((x) => x.conditionId === t.conditionId);
  const s = m?.outcomeSide[t.outcomeIndex === 1 ? 1 : 0] ?? null;
  if (!s) return null;
  return t.side === "BUY" ? s : s === "A" ? "B" : "A";
}
const live = (t: IntegrityTrade) => t.price > 0.02 && t.price < 0.98;

/** Price (0-1) of `side` in the series market from the last fill at or before `at`; null without one. */
export function seriesPriceAt(input: IntegrityInput, side: Side, at: number): number | null {
  const series = input.markets.find((m) => m.kind === "series" && m.outcomeSide.includes(side));
  if (!series) return null;
  let last: IntegrityTrade | null = null;
  for (const t of input.trades) if (t.conditionId === series.conditionId && t.ts <= at && t.price > 0.01 && t.price < 0.99 && (!last || t.ts >= last.ts)) last = t;
  if (!last) return null;
  const s = series.outcomeSide[last.outcomeIndex === 1 ? 1 : 0];
  return s === side ? last.price : 1 - last.price;
}

export interface MoneyWindow { A: number; B: number; total: number; wallets: number; top: Record<Side, { wallet: string; usd: number }[]> }
/** Directional money (US$) on each team between `from` and `to` (team markets only, decided prices excluded). */
export function moneyBetween(input: IntegrityInput, from: number, to: number): MoneyWindow {
  const out = { A: 0, B: 0 };
  const per: Record<Side, Map<string, number>> = { A: new Map(), B: new Map() };
  const wallets = new Set<string>();
  for (const t of input.trades) {
    if (t.ts < from || t.ts >= to || !live(t)) continue;
    const d = directionOf(input, t);
    if (!d) continue;
    const usd = t.size * t.price;
    out[d] += usd;
    per[d].set(t.wallet, (per[d].get(t.wallet) ?? 0) + usd);
    wallets.add(t.wallet);
  }
  const top = (s: Side) => [...per[s]].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([wallet, usd]) => ({ wallet, usd: Math.round(usd) }));
  return { A: Math.round(out.A), B: Math.round(out.B), total: Math.round(out.A + out.B), wallets: wallets.size, top: { A: top("A"), B: top("B") } };
}

export interface BotAnalysis {
  /** Money of the 6 h before the alert. */
  money6h: { total: number; wallets: number; sideShare: number | null };
  /** Price of the chosen side 6 h before the alert (null = no fill then). */
  priceBefore: number | null;
  reasons: string[];
}

export interface BotEntry {
  side: Side; team: string; conditionId: string; marketLabel: string; price: number; stakeUsd: number; feeUsd: number; analysis: BotAnalysis;
}

/** The entry at the alert instant, or null (no series market, no fill, or the side already costs more than 77¢). */
export function botEntryNow(input: IntegrityInput, side: Side, now: number, reasons: string[]): BotEntry | null {
  const series = input.markets.find((m) => m.kind === "series" && m.outcomeSide.includes(side));
  const p = seriesPriceAt(input, side, now);
  if (!series || p === null) return null;
  const price = Math.round(Math.min(0.99, p + FIX_BOT.slippage) * 1000) / 1000;
  if (price > FIX_BOT.maxPrice) return null;
  const w = moneyBetween(input, now - WINDOW_MS, now + 1);
  return {
    side, team: side === "A" ? input.teamA : input.teamB, conditionId: series.conditionId, marketLabel: series.label, price,
    stakeUsd: FIX_BOT.stakeUsd, feeUsd: Math.round(fixFeeUsd(FIX_BOT.stakeUsd, price) * 10_000) / 10_000,
    analysis: { money6h: { total: w.total, wallets: w.wallets, sideShare: w.total ? Math.round((w[side] / w.total) * 100) / 100 : null },
      priceBefore: seriesPriceAt(input, side, now - WINDOW_MS), reasons: reasons.slice(0, 3) },
  };
}

const odd = (p: number) => (1 / p).toFixed(2).replace(".", ",");
const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");

/** The "bet now" alert (bell + Telegram caption), short and clean (owner 2026-11-25: "muito texto"). */
export function botPickText(match: string, e: { team: string; price: number; stakeUsd: number; analysis: BotAnalysis | null }, score: number, stage: string,
  live?: string | null): { title: string; detail: string } {
  const a = e.analysis;
  const lines = [`${match} · ${stage === "live" ? `🔴 ao vivo${live ? ` · ${live}` : ""}` : "antes do jogo"}`, ""];
  if (a?.money6h.total) lines.push(`💰 ${usd(a.money6h.total)} em 6 h${a.money6h.sideShare !== null ? ` · ${Math.round(a.money6h.sideShare * 100)}% em ${e.team}` : ""}`);
  if (a?.priceBefore != null) lines.push(`📈 Odd ${odd(a.priceBefore)} → ${odd(e.price)}`);
  lines.push(`🚨 Índice ${score} · Suspeita alta`);
  lines.push(`🎯 Entrada ${usd(e.stakeUsd)} · banca de US$ 100 no jogo`);
  return { title: `🎯 BETAR: ${e.team} @ ${odd(e.price)}`, detail: lines.join("\n") };
}

export interface PhaseRow { label: string; from: number; to: number; A: number; B: number; top: Record<Side, { wallet: string; usd: number }[]> }
/**
 * The money of a match in phases (like the HeroFixeds table): 6 h before the alert, alert → start (when the alert came
 * before the start), and live until the end. Without an alert the anchor is the start.
 */
export function matchPhases(input: IntegrityInput, alertMs: number | null, endMs: number): PhaseRow[] {
  const k = input.kickoffMs;
  const anchor = alertMs ?? k;
  const rows: PhaseRow[] = [];
  const add = (label: string, from: number, to: number) => { if (to > from) { const w = moneyBetween(input, from, to); rows.push({ label, from, to, A: w.A, B: w.B, top: w.top }); } };
  add(alertMs ? "6 h antes do alerta" : "6 h antes do início", anchor - WINDOW_MS, anchor);
  if (alertMs && alertMs < k) add("Alerta → início", alertMs, k);
  add("Ao vivo", Math.max(anchor, k), endMs);
  return rows;
}

/** Team A's series price over time (≤ 120 points from `fromMs`, plus the last price before it), for the odds chart. */
export function oddsLine(input: IntegrityInput, endMs: number, fromMs = -Infinity): { t: number; p: number }[] {
  const series = input.markets.find((m) => m.kind === "series" && m.outcomeSide.includes("A"));
  if (!series) return [];
  const pts = input.trades.filter((t) => t.conditionId === series.conditionId && t.ts <= endMs && t.price > 0.01 && t.price < 0.99)
    .sort((a, b) => a.ts - b.ts).map((t) => ({ t: t.ts, p: series.outcomeSide[t.outcomeIndex === 1 ? 1 : 0] === "A" ? t.price : 1 - t.price }));
  const prior = pts.filter((q) => q.t < fromMs);
  const win = [...(prior.length ? [{ t: fromMs, p: prior[prior.length - 1]!.p }] : []), ...pts.filter((q) => q.t >= fromMs)];
  if (win.length <= 120) return win;
  const step = win.length / 120;
  return Array.from({ length: 120 }, (_, i) => win[Math.min(win.length - 1, Math.round(i * step))]!).concat(win[win.length - 1]!);
}

export interface BotMove { kind: "reforco" | "venda"; usd: number; price: number; shares: number; feeUsd: number; at: number; reason?: string }
export interface BotPickRow { matchId: string; match: string; side: Side; team: string; price: number; stakeUsd: number; feeUsd: number; enteredAt: number; stage: string;
  winner: Side | null; finished: boolean; analysis: BotAnalysis | null; moves?: BotMove[] }
export interface BotScore {
  picks: number; settled: number; won: number; staked: number; profit: number; roi: number | null;
  /** Average chance the market gave the chosen side (entry price) and hit rate minus it, in points. */
  implied: number | null; edgePp: number | null;
}
/** Money put in a pick: the entry plus the reinforcement. */
export const botStaked = (r: Pick<BotPickRow, "stakeUsd" | "moves">) => r.stakeUsd + (r.moves ?? []).filter((m) => m.kind === "reforco").reduce((s, m) => s + m.usd, 0);
/**
 * Result of a pick with its moves: sold = proceeds − fees − cost (whatever the winner); otherwise every share pays US$ 1
 * if the side won, 0 if it lost. Null while open.
 */
export const botProfit = (r: Pick<BotPickRow, "side" | "price" | "stakeUsd" | "feeUsd" | "winner" | "finished" | "moves">): number | null => {
  const moves = r.moves ?? [];
  const add = moves.find((m) => m.kind === "reforco");
  const sell = moves.find((m) => m.kind === "venda");
  const cost = r.stakeUsd + r.feeUsd + (add ? add.usd + add.feeUsd : 0);
  if (sell) return sell.usd - sell.feeUsd - cost;
  if (!r.finished || !r.winner) return null;
  const shares = r.stakeUsd / r.price + (add ? add.shares : 0);
  return (r.winner === r.side ? shares : 0) - cost;
};
/** Did the pick win (sold with profit counts as won). */
const botWon = (r: BotPickRow) => { const p = botProfit(r); return p !== null && (r.moves?.some((m) => m.kind === "venda") ? p > 0 : r.winner === r.side); };

export function botScore(rows: BotPickRow[]): BotScore {
  const settled = rows.filter((r) => botProfit(r) !== null);
  const won = settled.filter(botWon).length;
  const staked = settled.reduce((t, r) => t + botStaked(r), 0);
  const profit = Math.round(settled.reduce((t, r) => t + botProfit(r)!, 0) * 100) / 100;
  const implied = settled.length ? settled.reduce((t, r) => t + r.price, 0) / settled.length : null;
  return {
    picks: rows.length, settled: settled.length, won, staked, profit, roi: staked ? profit / staked : null,
    implied, edgePp: implied === null ? null : Math.round((won / settled.length - implied) * 1000) / 10,
  };
}

/** One line for the daily Telegram report. */
export function botScoreLine(s: BotScore, label: string): string {
  if (!s.picks) return `🎯 Palpites do bot ${label}: nenhum`;
  const signed = (x: number) => (x >= 0 ? "+" : "−") + usd(Math.abs(x));
  return `🎯 Palpites do bot ${label}: ${s.picks} (${s.won} ✅ ${s.settled - s.won} ❌${s.picks > s.settled ? ` · ${s.picks - s.settled} em aberto` : ""}) · ${signed(s.profit)} · ROI ${s.roi === null ? "—" : (s.roi >= 0 ? "+" : "") + Math.round(s.roi * 100) + "%"} (banca US$ 100 por jogo)`;
}

export type WhoKind = "elite" | "nova" | "grande";
export interface WhoEntered { wallet: string; name: string; kind: WhoKind; usd: number }
const NEW_ACCOUNT_MS = 120 * 86_400_000; // "conta nova" = Polymarket account up to 4 months old (R63)

/**
 * Who put money on the chosen side up to the alert (owner 2026-11-25, "quem entrou, se foi carteira elite, se foi conta
 * nova, o saldo que entraram"): elite wallets (the shared hand-picked list) first, then new accounts, then the biggest.
 */
export function whoEntered(input: IntegrityInput, side: Side, alertMs: number, elite: Map<string, string | null>, max = 3): WhoEntered[] {
  const per = new Map<string, number>();
  for (const t of input.trades) {
    if (t.ts > alertMs || t.ts < alertMs - 24 * 3_600_000 || !live(t) || directionOf(input, t) !== side) continue;
    per.set(t.wallet, (per.get(t.wallet) ?? 0) + t.size * t.price);
  }
  const short = (w: string) => `${w.slice(0, 6)}…${w.slice(-4)}`;
  const rows = [...per].filter(([, usd]) => usd >= 100).map(([wallet, usd]): WhoEntered => {
    const w = wallet.toLowerCase();
    const joined = input.walletJoined?.[w] ?? input.walletJoined?.[wallet];
    const kind: WhoKind = elite.has(w) ? "elite" : joined && alertMs - joined <= NEW_ACCOUNT_MS ? "nova" : "grande";
    return { wallet: w, name: (elite.get(w) || null) ?? short(w), kind, usd: Math.round(usd) };
  });
  const rank: Record<WhoKind, number> = { elite: 0, nova: 1, grande: 2 };
  return rows.sort((a, b) => rank[a.kind] - rank[b.kind] || b.usd - a.usd).slice(0, max);
}

/**
 * Why the pick won or lost, in plain lines (owner 2026-11-25, "se perdeu o gráfico baixa e analisa e fala o porquê, e se
 * alguém trocou de lado"): live money against or with the pick, wallets of the alert that switched side or sold before
 * the end. An observation of the money, never proof.
 */
export function outcomeWhy(input: IntegrityInput, side: Side, alertMs: number, endMs: number, won: boolean): string[] {
  const other: Side = side === "A" ? "B" : "A";
  const name = (s: Side) => (s === "A" ? input.teamA : input.teamB);
  const before = new Set<string>(), switched = new Set<string>(), sold = new Map<string, number>();
  for (const t of input.trades) if (t.ts <= alertMs && live(t) && directionOf(input, t) === side && t.side === "BUY") before.add(t.wallet);
  for (const t of input.trades) {
    if (t.ts <= alertMs || t.ts > endMs || !live(t) || !before.has(t.wallet)) continue;
    const d = directionOf(input, t);
    if (d === other && t.side === "BUY") switched.add(t.wallet);
    if (d === other && t.side === "SELL") sold.set(t.wallet, (sold.get(t.wallet) ?? 0) + t.size * t.price);
  }
  const liveMoney = moneyBetween(input, Math.max(alertMs, input.kickoffMs), endMs);
  const out: string[] = [];
  if (liveMoney.total >= 200) {
    const s = liveMoney[side], o = liveMoney[other];
    if (o > s * 1.3) out.push(`Ao vivo o dinheiro foi contra: ${usd(o)} em ${name(other)} x ${usd(s)} em ${name(side)}.`);
    else if (s > o * 1.3) out.push(`Ao vivo o dinheiro confirmou: ${usd(s)} em ${name(side)} x ${usd(o)} em ${name(other)}.`);
    else out.push(`Ao vivo o dinheiro ficou dividido (${usd(s)} x ${usd(o)}).`);
  }
  if (switched.size) out.push(`${switched.size} carteira(s) do alerta trocaram de lado para ${name(other)}.`);
  if (sold.size) out.push(`${sold.size} carteira(s) do alerta venderam antes do fim (${usd([...sold.values()].reduce((a, b) => a + b, 0))}).`);
  if (!out.length || (!switched.size && !sold.size && !won)) out.push(won ? "O dinheiro manteve o lado até o fim." : "Ninguém do alerta saiu: o dinheiro manteve o lado e o jogo foi para o outro time.");
  return out.slice(0, 3);
}

/** Wallets that bought one team and later the other (live side switches), counted by the team they went to. */
export function switchCounts(input: IntegrityInput, upTo: number): Record<Side, number> {
  const first = new Map<string, Side>();
  const went: Record<Side, Set<string>> = { A: new Set(), B: new Set() };
  for (const t of [...input.trades].sort((a, b) => a.ts - b.ts)) {
    if (t.ts > upTo || !live(t) || t.side !== "BUY" || t.size * t.price < 100) continue;
    const d = directionOf(input, t);
    if (!d) continue;
    const f = first.get(t.wallet);
    if (!f) first.set(t.wallet, d);
    else if (f !== d) went[d].add(t.wallet);
  }
  return { A: went.A.size, B: went.B.size };
}
