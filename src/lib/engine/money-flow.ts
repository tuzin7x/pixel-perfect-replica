/**
 * Money-flow narrative (7x NEXT, seção 3.5 G): "onde entrou o dinheiro?", "o que mudou em 1, 5 e 15 minutos?",
 * "quais grandes carteiras acompanharam ou contrariaram o fluxo?". Pure and deterministic; it reads only the
 * fills the 7x observed (a sample of the market, never the total volume) and uses the same direction rule as the
 * integrity index (`directionalFills`): buying a team's outcome, or selling the other team's, is money toward it.
 */
import { directionalFills, type IntegrityInput, type MarketKind, type Side } from "./match-integrity";

export const FLOW_WINDOWS_MIN = [1, 5, 15] as const;
/** A side "leads" only with at least this share of the directional money. */
export const LEAD_SHARE = 0.6;
/** Below this observed money there is nothing to narrate. */
export const MIN_FLOW_USD = 500;

export interface SideSplit { A: number; B: number; total: number; leader: Side | null; leaderShare: number | null }
export interface FlowWindow { minutes: number; split: SideSplit; fills: number }
export interface FlowMarket { conditionId: string; label: string; kind: MarketKind; mapNumber: number | null; split: SideSplit; fills: number; lastPriceA: number | null }
export interface FlowWallet { wallet: string; toA: number; toB: number; usd: number; net: Side | null; stance: "acompanhou" | "contrariou" | "dividido"; fills: number; lastTs: number }
export interface MoneyFlow {
  asOf: number;
  teamA: string;
  teamB: string;
  overall: SideSplit;
  windows: FlowWindow[];
  markets: FlowMarket[];
  wallets: FlowWallet[];
  /** Series price of team A: first and last observed in the last 15 minutes, when there are fills. */
  price15: { from: number; to: number } | null;
  fills: number;
  headline: string;
  lines: string[];
}

export function split(A: number, B: number): SideSplit {
  const total = A + B;
  if (!(total > 0)) return { A, B, total: 0, leader: null, leaderShare: null };
  const leader: Side = A >= B ? "A" : "B";
  const share = Math.max(A, B) / total;
  return { A, B, total, leader: share >= LEAD_SHARE ? leader : null, leaderShare: share };
}

const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
const pct = (x: number) => Math.round(x * 100) + "%";

export function summarizeMoneyFlow(input: IntegrityInput, asOf: number, bigWalletUsd = 1_000): MoneyFlow {
  const fills = directionalFills(input, asOf);
  const name = (s: Side) => (s === "A" ? input.teamA : input.teamB);
  const sum = (xs: typeof fills) => {
    let A = 0, B = 0;
    for (const f of xs) { if (f.toward === "A") A += f.usd; else B += f.usd; }
    return split(A, B);
  };
  const overall = sum(fills);
  const windows = FLOW_WINDOWS_MIN.map((minutes) => {
    const xs = fills.filter((f) => f.ts > asOf - minutes * 60_000);
    return { minutes, split: sum(xs), fills: xs.length };
  });
  const byMarket = new Map<string, typeof fills>();
  for (const f of fills) byMarket.set(f.conditionId, [...(byMarket.get(f.conditionId) ?? []), f]);
  const rank = (k: MarketKind) => (k === "series" ? 0 : k === "map" ? 1 : 2);
  const markets: FlowMarket[] = [...byMarket.values()].map((xs) => ({
    conditionId: xs[0]!.conditionId, label: xs[0]!.marketLabel, kind: xs[0]!.kind, mapNumber: xs[0]!.mapNumber,
    split: sum(xs), fills: xs.length, lastPriceA: xs[xs.length - 1]!.pA,
  })).sort((a, b) => rank(a.kind) - rank(b.kind) || (a.mapNumber ?? 0) - (b.mapNumber ?? 0) || b.split.total - a.split.total);
  const byWallet = new Map<string, typeof fills>();
  for (const f of fills) byWallet.set(f.wallet, [...(byWallet.get(f.wallet) ?? []), f]);
  const wallets: FlowWallet[] = [...byWallet.entries()].map(([wallet, xs]) => {
    const s = sum(xs);
    const net = s.leader;
    const stance: FlowWallet["stance"] = !net || !overall.leader ? "dividido" : net === overall.leader ? "acompanhou" : "contrariou";
    return { wallet, toA: s.A, toB: s.B, usd: s.total, net, stance, fills: xs.length, lastTs: xs[xs.length - 1]!.ts };
  }).filter((w) => w.usd >= bigWalletUsd).sort((a, b) => b.usd - a.usd).slice(0, 10);
  const series = fills.filter((f) => f.kind === "series" && f.ts > asOf - 15 * 60_000);
  const price15 = series.length >= 2 ? { from: series[0]!.pA, to: series[series.length - 1]!.pA } : null;

  const lines: string[] = [];
  let headline: string;
  if (overall.total < MIN_FLOW_USD) {
    headline = `Pouco dinheiro observado até agora (${usd(overall.total)}): ainda não há fluxo para ler.`;
  } else if (overall.leader) {
    headline = `${pct(overall.leaderShare!)} do dinheiro observado foi para ${name(overall.leader)} (${usd(overall[overall.leader])} de ${usd(overall.total)}).`;
  } else {
    headline = `Dinheiro dividido: ${input.teamA} ${usd(overall.A)} × ${input.teamB} ${usd(overall.B)}. Nenhum lado passou de ${pct(LEAD_SHARE)}.`;
  }
  const w15 = windows[2]!.split;
  if (w15.total >= MIN_FLOW_USD) {
    lines.push(w15.leader
      ? `Nos últimos 15 min entraram ${usd(w15.total)}, ${pct(w15.leaderShare!)} em ${name(w15.leader)}${overall.leader && w15.leader !== overall.leader ? " (o contrário do fluxo acumulado)" : ""}.`
      : `Nos últimos 15 min entraram ${usd(w15.total)}, sem lado dominante.`);
  } else lines.push("Nos últimos 15 min quase nada entrou.");
  if (price15 && Math.abs(price15.to - price15.from) >= 0.03) {
    const up: Side = price15.to > price15.from ? "A" : "B";
    lines.push(`O preço da série andou a favor de ${name(up)}: ${input.teamA} de ${Math.round(price15.from * 100)}¢ para ${Math.round(price15.to * 100)}¢ em 15 min.`);
  }
  const against = wallets.filter((w) => w.stance === "contrariou");
  const along = wallets.filter((w) => w.stance === "acompanhou");
  if (wallets.length) lines.push(overall.leader
    ? `${wallets.length} carteira(s) com ${usd(bigWalletUsd)} ou mais: ${along.length} acompanharam o fluxo, ${against.length} foram contra.`
    : `${wallets.length} carteira(s) com ${usd(bigWalletUsd)} ou mais; como o dinheiro está dividido, não há um fluxo para seguir ou contrariar.`);
  const top = markets.filter((m) => m.kind !== "series" && m.split.total >= MIN_FLOW_USD)[0];
  if (top?.split.leader) lines.push(`No ${top.label}, ${pct(top.split.leaderShare!)} foi para ${name(top.split.leader)}.`);
  return { asOf, teamA: input.teamA, teamB: input.teamB, overall, windows, markets, wallets, price15, fills: fills.length, headline, lines };
}
