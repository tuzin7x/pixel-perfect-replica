/**
 * Wallet edge vs entry price (7x NEXT, seção 7): "esta carteira acerta mais do que o preço que pagou dizia?".
 * Pure. One observation per (market, outcome) the wallet BOUGHT and that is resolved: implied probability =
 * cost-weighted average entry price, outcome = won (1) or lost (0). Excess = hit rate − mean implied probability,
 * with a 95% interval and a calibration z-test (null: prices were fair). With many wallets compared, some look
 * good by luck, so "incomum" needs p below 0.05 / wallets compared (Bonferroni). Never a claim about identity,
 * intent or insider information; a sporting win is not a financial profit.
 */
export interface EdgeFill { conditionId: string; outcomeIndex: number; side: "BUY" | "SELL"; size: number; price: number }
export type Resolve = (conditionId: string, outcomeIndex: number) => "won" | "lost" | null;

export const EDGE_MIN_N = 20;

export interface WalletEdge {
  n: number;
  /** Positions bought but not resolved yet (or resolution unknown). */
  pending: number;
  hitRate: number | null;
  impliedMean: number | null;
  excess: number | null;
  ci95: [number, number] | null;
  z: number | null;
  pValue: number | null;
  /** p threshold after Bonferroni for `comparisons` wallets. */
  threshold: number;
  /** Held-to-resolution return on the cost of the resolved positions. */
  roiToResolution: number | null;
  costUsd: number;
  verdict: "amostra_pequena" | "acima_do_preco" | "abaixo_do_preco" | "compativel";
  text: string;
}

/** Standard normal CDF (Abramowitz-Stegun 7.1.26, |error| < 1.5e-7). */
export function normCdf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

export function walletEdge(fills: EdgeFill[], resolve: Resolve, comparisons = 1): WalletEdge {
  const pos = new Map<string, { c: string; o: number; cost: number; shares: number }>();
  for (const f of fills) {
    if (f.side !== "BUY" || !(f.size > 0) || !(f.price > 0 && f.price < 1)) continue;
    const k = f.conditionId + "|" + f.outcomeIndex;
    const p = pos.get(k) ?? { c: f.conditionId, o: f.outcomeIndex, cost: 0, shares: 0 };
    p.cost += f.size * f.price; p.shares += f.size;
    pos.set(k, p);
  }
  const obs: { p: number; y: number; cost: number; shares: number }[] = [];
  let pending = 0;
  for (const v of pos.values()) {
    const p = v.cost / v.shares;
    const r = resolve(v.c, v.o);
    if (!r) { pending++; continue; }
    // Entries at a settled price carry no forecast.
    if (p < 0.03 || p > 0.97) continue;
    obs.push({ p, y: r === "won" ? 1 : 0, cost: v.cost, shares: v.shares });
  }
  const n = obs.length;
  const threshold = 0.05 / Math.max(1, comparisons);
  const costUsd = obs.reduce((s, o) => s + o.cost, 0);
  if (!n) return { n, pending, hitRate: null, impliedMean: null, excess: null, ci95: null, z: null, pValue: null, threshold, roiToResolution: null, costUsd, verdict: "amostra_pequena", text: "Nenhuma posição comprada já resolvida: ainda não dá para comparar com o preço." };
  const hitRate = obs.reduce((s, o) => s + o.y, 0) / n;
  const impliedMean = obs.reduce((s, o) => s + o.p, 0) / n;
  const excess = hitRate - impliedMean;
  const d = obs.map((o) => o.y - o.p);
  const sd = n > 1 ? Math.sqrt(d.reduce((s, x) => s + (x - excess) ** 2, 0) / (n - 1)) : null;
  const ci95: [number, number] | null = sd != null ? [excess - 1.96 * sd / Math.sqrt(n), excess + 1.96 * sd / Math.sqrt(n)] : null;
  const v0 = obs.reduce((s, o) => s + o.p * (1 - o.p), 0);
  const z = v0 > 0 ? d.reduce((s, x) => s + x, 0) / Math.sqrt(v0) : null;
  const pValue = z == null ? null : 2 * (1 - normCdf(Math.abs(z)));
  const roiToResolution = costUsd > 0 ? (obs.reduce((s, o) => s + o.y * o.shares, 0) - costUsd) / costUsd : null;
  const pp = (x: number) => (x >= 0 ? "+" : "") + Math.round(x * 100) + " pp";
  let verdict: WalletEdge["verdict"];
  let text: string;
  if (n < EDGE_MIN_N) {
    verdict = "amostra_pequena";
    text = `Só ${n} posição(ões) resolvida(s); são precisas pelo menos ${EDGE_MIN_N} para qualquer leitura. Até agora: acertou ${Math.round(hitRate * 100)}% contra ${Math.round(impliedMean * 100)}% que o preço indicava.`;
  } else if (pValue != null && pValue < threshold) {
    verdict = excess > 0 ? "acima_do_preco" : "abaixo_do_preco";
    text = excess > 0
      ? `Acertou ${Math.round(hitRate * 100)}% das ${n} posições, contra ${Math.round(impliedMean * 100)}% que os preços pagos indicavam (${pp(excess)}). Diferença incomum mesmo depois da correção por ${comparisons} carteira(s) comparada(s). Não prova informação privilegiada.`
      : `Acertou ${Math.round(hitRate * 100)}%, abaixo dos ${Math.round(impliedMean * 100)}% que os preços indicavam (${pp(excess)}), uma diferença incomum.`;
  } else {
    verdict = "compativel";
    text = `Acertou ${Math.round(hitRate * 100)}% das ${n} posições, contra ${Math.round(impliedMean * 100)}% que os preços pagos indicavam (${pp(excess)}). Diferença compatível com acaso.`;
  }
  return { n, pending, hitRate, impliedMean, excess, ci95, z, pValue, threshold, roiToResolution, costUsd, verdict, text };
}
