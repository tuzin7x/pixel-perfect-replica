/**
 * Final report of a match (owner 2026-11-24: "faz o bot gerar relatório"): once a series ends, one plain summary of
 * what the 7x saw: who won, the peak of the fix index and the side it pointed to, whether that side won, suspicious
 * and elite wallets and the simulated entry. Display / alerting only (R63/R64): never a pick, result or settlement
 * input; the winner comes from the official source (or, until it closes, the Polymarket price at 98%+, labelled so).
 */
import type { FixLevel } from "./fix-score";

type Side = "A" | "B";
export interface FinalReportInput {
  matchId: string; teamA: string; teamB: string;
  winner: Side | null; winnerSource: "oficial" | "polymarket" | null; score: string | null;
  fixPeak: { score: number; level: FixLevel; side: Side | null; reasons: string[] } | null;
  totalUsd: number | null;
  suspicious: { A: number; B: number };
  elite: { username: string | null; side: Side | null; usd: number }[];
  paper: { side: Side; stakeUsd: number; price: number; feeUsd: number } | null;
}
export interface FinalReport {
  matchId: string; title: string; headline: string; lines: string[];
  /** Did the side the fix index pointed to win? null = no side, no winner or index below "Suspeita". */
  indexHit: boolean | null;
  priority: 2 | 3;
}

const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
const LEVEL: Record<FixLevel, string> = { normal: "Normal", atencao: "Atenção", suspeita: "Suspeita", alta: "Suspeita alta" };

export function finalReport(i: FinalReportInput): FinalReport {
  const name = (s: Side) => (s === "A" ? i.teamA : i.teamB);
  const lines: string[] = [];
  const won = i.winner ? `${name(i.winner)} venceu${i.score ? ` (${i.score})` : ""}${i.winnerSource === "polymarket" ? " — pela Polymarket; o resultado oficial ainda não fechou" : ""}` : "Vencedor ainda não confirmado";
  lines.push(won + ".");
  const p = i.fixPeak;
  let indexHit: boolean | null = null;
  if (p) {
    lines.push(`Índice de fix: pico de ${p.score} pontos (${LEVEL[p.level]})${p.side ? `, dinheiro apontando para ${name(p.side)}` : ""}.`);
    if (p.side && i.winner && (p.level === "suspeita" || p.level === "alta")) {
      indexHit = p.side === i.winner;
      lines.push(indexHit ? `O lado que o índice apontou venceu.` : `O lado que o índice apontou perdeu.`);
    }
    if (p.reasons.length) lines.push("Principais sinais: " + p.reasons.slice(0, 3).join(" · "));
  } else lines.push("O índice de fix não chegou a ser calculado para este jogo.");
  if (i.totalUsd) lines.push(`Dinheiro observado: ${usd(i.totalUsd)}.`);
  const sA = i.suspicious.A, sB = i.suspicious.B;
  if (sA + sB) lines.push(`Carteiras suspeitas: ${sA} em ${i.teamA}, ${sB} em ${i.teamB}${i.winner ? ` (${i.winner === "A" ? sA : sB} no lado vencedor)` : ""}.`);
  if (i.elite.length) {
    const byName = i.elite.slice(0, 3).map((e) => `${e.username ?? "carteira elite"} ${usd(e.usd)}${e.side ? " em " + name(e.side) : ""}`);
    lines.push(`Dinheiro esperto: ${byName.join(", ")}${i.elite.length > 3 ? ` e mais ${i.elite.length - 3}` : ""}.`);
  }
  if (i.paper) {
    const r = !i.winner ? "pendente" : i.paper.side === i.winner ? `ganhou ${usd(i.paper.stakeUsd / i.paper.price - i.paper.stakeUsd - i.paper.feeUsd)}` : `perdeu ${usd(i.paper.stakeUsd + i.paper.feeUsd)}`;
    lines.push(`Simulação (US$ 10 em ${name(i.paper.side)} a ${(i.paper.price * 100).toFixed(1).replace(".", ",")}¢): ${r}.`);
  }
  const level = p?.level ?? "normal";
  const headline = level === "alta" || level === "suspeita"
    ? `${LEVEL[level]} (${p!.score}/100)${indexHit === null ? "" : indexHit ? " · lado apontado venceu" : " · lado apontado perdeu"}`
    : `Sem suspeita relevante${p ? ` (pico de ${p.score} pontos)` : ""}`;
  return {
    matchId: i.matchId, title: `Relatório final: ${i.teamA} x ${i.teamB}`, headline, lines, indexHit,
    priority: level === "alta" || level === "suspeita" ? 2 : 3,
  };
}
