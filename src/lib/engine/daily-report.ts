/**
 * Daily results report (owner 2026-11-25, "relatório todo dia"): every finished match of one day with what the 7x saw
 * before the result (fix index peak, money side, new accounts, the owner's elite wallets, possible insiders, side
 * switches) and whether the money side won, plus the day's numbers, a fixed-stake simulation and a plain reading.
 * Pure. Display only (R63/R64): never a pick, result or settlement input.
 */
import type { FixLevel } from "./fix-score";

type Side = "A" | "B";
// Owner 2026-11-25: the simulation uses the same unit as the bot, US$ 100 per match.
export const DAILY_STAKE_USD = 100;
const LEVEL_RANK: Record<FixLevel, number> = { normal: 0, atencao: 1, suspeita: 2, alta: 3 };

export interface DailyMatchInput {
  matchId: string; teamA: string; teamB: string; tier: string | null; tournament: string | null; format: string | null;
  kickoffMs: number; status: string; winner: Side | null; score: string | null;
  /** Peak of the fix index over the whole match, live included (current version when there is one). */
  peak: { score: number; level: FixLevel; side: Side | null; openA: number | null; totalUsd: number | null; reasons: string[] } | null;
  /**
   * The reading BEFORE kickoff (highest pre-match score, its side and opening price). The money side, the alerts and the
   * simulation use only this, never a reading taken during or after the game (no hindsight).
   */
  pre?: { score: number; level: FixLevel; side: Side | null; openA: number | null } | null;
  /** Distinct wallets per side by signal (from the stored wallet events of the match). */
  wallets: { nova: Record<Side, number>; insider: Record<Side, number>; trocou: number };
  /** The owner's elite wallets that entered, money per side. */
  elite: Record<Side, number>;
}

export interface DailyMatchRow extends DailyMatchInput {
  moneySide: Side | null;
  /** null = no money side or no winner yet. */
  moneySideWon: boolean | null;
  /** Team the money went against when the index reached Suspeita or more (possible throwing, never proof). */
  throwSuspect: Side | null;
  /** Fixed stake on the money side at its opening price, null without price or result. */
  simProfit: number | null;
  /** The plain "why" in one line. */
  why: string;
}

export interface DailyReport {
  rows: DailyMatchRow[];
  pending: number;
  totals: {
    matches: number; withSide: number; moneySideWon: number;
    alerts: number; alertHits: number; alertResolved: number;
    simBets: number; simProfit: number; simStaked: number;
    volumeUsd: number; nova: number; insider: number; eliteUsd: number; trocou: number;
  };
  /** Cumulative simulated result after each bet, in match order (for the chart). */
  curve: { matchId: string; label: string; cum: number; won: boolean }[];
  opinion: string[];
}

const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
const pctTxt = (a: number, b: number) => (b ? Math.round((a / b) * 100) + "%" : "—");

export function dailyRow(m: DailyMatchInput): DailyMatchRow {
  const pre = m.pre === undefined ? m.peak : m.pre;
  const moneySide = pre?.side ?? null;
  const moneySideWon = moneySide && m.winner ? moneySide === m.winner : null;
  const alert = pre ? LEVEL_RANK[pre.level] >= LEVEL_RANK.suspeita : false;
  const throwSuspect: Side | null = alert && moneySide ? (moneySide === "A" ? "B" : "A") : null;
  const priceSide = moneySide && pre?.openA != null && pre.openA > 0 && pre.openA < 1 ? (moneySide === "A" ? pre.openA : 1 - pre.openA) : null;
  const simProfit = moneySideWon === null || priceSide === null ? null : moneySideWon ? DAILY_STAKE_USD / priceSide - DAILY_STAKE_USD : -DAILY_STAKE_USD;
  const name = (s: Side) => (s === "A" ? m.teamA : m.teamB);
  const parts: string[] = [];
  if (m.peak?.reasons.length) parts.push(m.peak.reasons[0]!);
  for (const s of ["A", "B"] as const) {
    if (m.wallets.insider[s]) parts.push(`${m.wallets.insider[s]} possível(is) insider(s) em ${name(s)}`);
    if (m.wallets.nova[s] >= 2) parts.push(`${m.wallets.nova[s]} contas novas em ${name(s)}`);
    if (m.elite[s] > 0) parts.push(`elite 👑 ${usd(m.elite[s])} em ${name(s)}`);
  }
  const why = parts.length ? parts.slice(0, 3).join(" · ") : moneySide ? `Dinheiro em ${name(moneySide)} sem sinal forte.` : "Sem dinheiro suficiente para ler um lado.";
  return { ...m, moneySide, moneySideWon, throwSuspect, simProfit, why };
}

export function dailyReport(matches: DailyMatchInput[]): DailyReport {
  const done = matches.filter((m) => m.status === "finished" && m.winner).sort((a, b) => a.kickoffMs - b.kickoffMs);
  const rows = done.map(dailyRow);
  const t = { matches: rows.length, withSide: 0, moneySideWon: 0, alerts: 0, alertHits: 0, alertResolved: 0, simBets: 0, simProfit: 0, simStaked: 0, volumeUsd: 0, nova: 0, insider: 0, eliteUsd: 0, trocou: 0 };
  const curve: DailyReport["curve"] = [];
  for (const r of rows) {
    if (r.moneySideWon !== null) { t.withSide++; if (r.moneySideWon) t.moneySideWon++; }
    const pre = r.pre === undefined ? r.peak : r.pre;
    if (pre && LEVEL_RANK[pre.level] >= LEVEL_RANK.suspeita) { t.alerts++; if (r.moneySideWon !== null) { t.alertResolved++; if (r.moneySideWon) t.alertHits++; } }
    if (r.simProfit !== null) {
      t.simBets++; t.simStaked += DAILY_STAKE_USD; t.simProfit += r.simProfit;
      curve.push({ matchId: r.matchId, label: `${r.teamA} x ${r.teamB}`, cum: Math.round(t.simProfit * 100) / 100, won: r.simProfit > 0 });
    }
    t.volumeUsd += r.peak?.totalUsd ?? 0;
    t.nova += r.wallets.nova.A + r.wallets.nova.B;
    t.insider += r.wallets.insider.A + r.wallets.insider.B;
    t.eliteUsd += r.elite.A + r.elite.B;
    t.trocou += r.wallets.trocou;
  }
  t.simProfit = Math.round(t.simProfit * 100) / 100;
  return { rows: rows.reverse(), pending: matches.length - done.length, totals: t, curve, opinion: opinion(t) };
}

/** The 7x reading of the day: what the numbers say, and how much (or how little) to trust them. */
function opinion(t: DailyReport["totals"]): string[] {
  const out: string[] = [];
  if (!t.matches) return ["Nenhum jogo acompanhado terminou neste dia ainda."];
  if (t.withSide) {
    const rate = t.moneySideWon / t.withSide;
    out.push(`O lado do dinheiro venceu ${t.moneySideWon} de ${t.withSide} jogos (${pctTxt(t.moneySideWon, t.withSide)}). ${rate >= 0.6 ? "O dinheiro leu bem o dia." : rate <= 0.4 ? "O dinheiro errou mais do que acertou: dia de zebras ou de dinheiro mal informado." : "Dia equilibrado: o dinheiro não deu vantagem clara."}`);
  }
  if (t.alerts) out.push(t.alertResolved ? `Alertas (Suspeita ou mais): ${t.alertHits} de ${t.alertResolved} confirmaram o lado apontado.${t.alertResolved < 5 ? " Amostra pequena: um dia não prova nada sobre o índice." : ""}` : `${t.alerts} alerta(s) ainda sem resultado.`);
  else out.push("Nenhum jogo chegou a Suspeita no índice: nada de anormal no dinheiro hoje.");
  if (t.simBets) out.push(`Seguir o lado do dinheiro com ${usd(DAILY_STAKE_USD)} por jogo, no preço de abertura, daria ${t.simProfit >= 0 ? "+" : "−"}${usd(Math.abs(t.simProfit))} (${t.simStaked ? (t.simProfit >= 0 ? "+" : "") + Math.round((t.simProfit / t.simStaked) * 100) + "%" : "—"}). Simulação sem taxa; não é recomendação.`);
  if (t.insider) out.push(`${t.insider} carteira(s) com 3+ sinais fortes ao mesmo tempo (possível insider). Vale abrir a análise desses jogos.`);
  return out;
}

/** The daily report as one Telegram message (owner 2026-11-25), plain text. */
export function dailyTelegramText(r: DailyReport, dayLabel: string, link: string, botLines: string[] = []): string {
  const t = r.totals;
  if (!t.matches) return [`📊 Resultados de ${dayLabel}`, "Nenhum jogo acompanhado terminou neste dia.", ...botLines, `🔗 ${link}`].join("\n");
  const signed = (x: number) => (x >= 0 ? "+" : "−") + "US$ " + Math.abs(x).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const lines = [`📊 Resultados de ${dayLabel} · ${t.matches} jogos`];
  lines.push(t.withSide ? `• Lado do dinheiro (antes do jogo) venceu ${t.moneySideWon} de ${t.withSide} (${Math.round((t.moneySideWon / t.withSide) * 100)}%)` : "• Sem lado do dinheiro claro nos jogos do dia");
  lines.push(t.alerts ? `• Alertas Suspeita+: ${t.alertHits} de ${t.alertResolved} confirmaram o lado` : "• Nenhum jogo chegou a Suspeita antes do início");
  if (t.simBets) lines.push(`• Simulação US$ 100 por jogo: ${signed(t.simProfit)} (${t.simStaked ? Math.round((t.simProfit / t.simStaked) * 100) : 0}%)`);
  const withElite = r.rows.filter((m) => m.elite.A + m.elite.B > 0).length;
  const withNova = r.rows.filter((m) => m.wallets.nova.A + m.wallets.nova.B > 0).length;
  if (botLines.length) lines.push(...botLines);
  lines.push(`• Destaques: ${withElite} jogo(s) com elite 👑, ${withNova} com contas novas, ${t.insider} possível(is) insider(s)`);
  const top = [...r.rows].filter((m) => m.pre).sort((a, b) => (b.pre?.score ?? 0) - (a.pre?.score ?? 0)).slice(0, 3);
  if (top.length) {
    lines.push("", "Jogos mais suspeitos antes do início:");
    for (const m of top) {
      const side = m.moneySide ? (m.moneySide === "A" ? m.teamA : m.teamB) : null;
      lines.push(`${m.moneySideWon === true ? "✅" : m.moneySideWon === false ? "❌" : "•"} ${m.teamA} x ${m.teamB} · índice ${m.pre!.score}${side ? ` · dinheiro em ${side}` : ""}${m.score ? ` · ${m.score}` : ""}`);
    }
  }
  lines.push("", `🔗 ${link}`);
  return lines.join("\n");
}
