/**
 * Copytrade simulator (redesign 2026-11-23). Pure and deterministic.
 *
 * Modes: "observar" (only lists the followed wallets' trades), "simular" (this file: what a copy would have
 * cost and returned) and "real" (blocked: Polymarket is close-only for Brazil, API included, R58).
 *
 * Honesty rules:
 * - the copy NEVER uses the original wallet's size: a fixed stake from the rules.
 * - the price is the first price the market showed AFTER the system received the original fill (another
 *   observed fill of the same outcome), plus slippage and the taker fee. No price in time = missed, never filled.
 * - a resolved result comes from the official series winner or from the market's resolved price; else pending.
 */

export const COPY_MODE_LABEL = { observar: "Observar", simular: "Simular", real: "Real (bloqueado)" } as const;
export type CopyMode = keyof typeof COPY_MODE_LABEL;

/** The executor for real orders is not built on purpose: nothing below can send an order. */
/** Dona 2026-11-23 (conta na Colômbia): the executor exists (`trading.server.ts`); each order is still gated by the
 * switches, the US$ limits and Polymarket's geoblock answer. */
export const REAL_TRADING_ENABLED = true as const;

export interface CopyRules {
  /** Only copy original fills at least this large (US$). */
  minSourceUsd: number;
  /** My fixed amount per copy (US$). */
  stakeUsd: number;
  /** Never pay more than this per share. */
  maxPrice: number;
  /** Never buy below this (near-resolved markets). */
  minPrice: number;
  /** Max distance between my price and the original wallet's price (0-1). */
  maxPriceDiff: number;
  /** How long after the original fill a price may still be used (seconds). */
  maxSignalAgeSec: number;
  /** Exposure caps. */
  maxPerMatchUsd: number;
  maxPerDayUsd: number;
  /** Copy sells as exits of an existing copied position (never as a short). */
  copySells: boolean;
}

export const DEFAULT_COPY_RULES: CopyRules = {
  minSourceUsd: 1_000,
  stakeUsd: 10,
  maxPrice: 0.85,
  minPrice: 0.05,
  maxPriceDiff: 0.03,
  maxSignalAgeSec: 180,
  maxPerMatchUsd: 30,
  maxPerDayUsd: 100,
  copySells: true,
};

export const SLIPPAGE = 0.01;
export const FEE_RATE = 0.05;
export const takerFee = (price: number) => FEE_RATE * price * (1 - price);

export interface SourceFill {
  id: string;
  wallet: string;
  conditionId: string;
  outcomeIndex: number;
  outcome: string;
  side: "BUY" | "SELL";
  size: number;
  price: number;
  /** Execution (ms). */
  ts: number;
  /** When the system received it (ms). */
  receivedAt: number;
  marketLabel: string;
  /** Fixture the market belongs to, for the per-match cap. */
  matchId: string | null;
  txHash?: string | null;
}

export interface PriceSeen { price: number; at: number }

export type CopyState = "simulado" | "descartado" | "saida_simulada";

export interface CopyDecision {
  source: SourceFill;
  state: CopyState;
  reasons: string[];
  /** My price per share incl. slippage (before fee). */
  price: number | null;
  priceAt: number | null;
  delaySec: number | null;
  shares: number | null;
  costUsd: number | null;
  result: "won" | "lost" | "pending" | null;
  profitUsd: number | null;
}

export const sourceUsd = (f: SourceFill) => f.size * f.price;
const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * First observed price of the same outcome after the system received `f` (any other wallet's fill), as a
 * stand-in for the price I could have got. A SELL of the outcome at p is a fill at p too.
 */
export function firstPriceAfter(f: SourceFill, all: SourceFill[], maxAgeSec: number): PriceSeen | null {
  let best: SourceFill | null = null;
  for (const g of all) {
    if (g.id === f.id || g.conditionId !== f.conditionId || g.outcomeIndex !== f.outcomeIndex) continue;
    if (g.ts < f.receivedAt || g.ts - f.ts > maxAgeSec * 1000) continue;
    if (!best || g.ts < best.ts) best = g;
  }
  return best ? { price: best.price, at: best.ts } : null;
}

/** Resolved outcome from the last observed fills: >= 0.97 won, <= 0.03 lost, else unknown. */
export function resolvedFromFills(conditionId: string, outcomeIndex: number, all: SourceFill[]): "won" | "lost" | null {
  const fs = all.filter((g) => g.conditionId === conditionId).sort((a, b) => a.ts - b.ts);
  const last = fs[fs.length - 1];
  if (!last) return null;
  const p = last.outcomeIndex === outcomeIndex ? last.price : 1 - last.price;
  return p >= 0.97 ? "won" : p <= 0.03 ? "lost" : null;
}

export interface CopyContext {
  /** Every observed fill of the same markets (followed or not), for prices and resolution. */
  marketFills: SourceFill[];
  /** Official result when known: conditionId|outcomeIndex -> won/lost. */
  official?: Record<string, "won" | "lost">;
}

/** Run the rules over the followed wallets' fills in time order. */
export function simulateCopytrade(followed: SourceFill[], rules: CopyRules, ctx: CopyContext): CopyDecision[] {
  const out: CopyDecision[] = [];
  const perMatch = new Map<string, number>();
  const perDay = new Map<string, number>();
  const open = new Map<string, { shares: number; cost: number }>(); // condition|outcome -> my simulated position
  for (const f of [...followed].sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id))) {
    const reasons: string[] = [];
    const key = f.conditionId + "|" + f.outcomeIndex;
    const base = { source: f, price: null, priceAt: null, delaySec: null, shares: null, costUsd: null, result: null, profitUsd: null } as const;
    if (sourceUsd(f) < rules.minSourceUsd) continue; // below the threshold: not an opportunity at all
    if (f.side === "SELL") {
      const pos = open.get(key);
      if (!rules.copySells) reasons.push("vendas não são copiadas nas suas regras");
      else if (!pos) reasons.push("a carteira vendeu, mas você não tinha posição copiada nesse lado");
      if (reasons.length) { out.push({ ...base, state: "descartado", reasons }); continue; }
      const seen = firstPriceAfter(f, ctx.marketFills, rules.maxSignalAgeSec);
      if (!seen) { out.push({ ...base, state: "descartado", reasons: ["nenhum preço observado a tempo para sair"] }); continue; }
      const price = Math.max(0.01, seen.price - SLIPPAGE);
      const proceeds = pos!.shares * (price - takerFee(price));
      open.delete(key);
      out.push({ ...base, state: "saida_simulada", reasons: ["saída acompanhando a venda da carteira"], price, priceAt: seen.at,
        delaySec: Math.round((seen.at - f.ts) / 1000), shares: pos!.shares, costUsd: pos!.cost, result: proceeds >= pos!.cost ? "won" : "lost", profitUsd: proceeds - pos!.cost });
      continue;
    }
    const seen = firstPriceAfter(f, ctx.marketFills, rules.maxSignalAgeSec);
    if (!seen) reasons.push(`nenhum preço observado em até ${rules.maxSignalAgeSec} s depois do sinal (oportunidade perdida)`);
    const price = seen ? Math.min(0.99, seen.price + SLIPPAGE) : null;
    if (price != null) {
      if (price > rules.maxPrice) reasons.push(`preço ${Math.round(price * 100)}¢ acima do máximo de ${Math.round(rules.maxPrice * 100)}¢`);
      if (price < rules.minPrice) reasons.push(`preço ${Math.round(price * 100)}¢ abaixo do mínimo (mercado quase decidido)`);
      if (price - f.price > rules.maxPriceDiff) reasons.push(`o preço já andou ${Math.round((price - f.price) * 100)}¢ desde a compra original (máx. ${Math.round(rules.maxPriceDiff * 100)}¢)`);
    }
    const m = f.matchId ?? f.conditionId;
    if ((perMatch.get(m) ?? 0) + rules.stakeUsd > rules.maxPerMatchUsd) reasons.push(`limite por partida (US$ ${rules.maxPerMatchUsd}) atingido`);
    const d = dayKey(f.ts);
    if ((perDay.get(d) ?? 0) + rules.stakeUsd > rules.maxPerDayUsd) reasons.push(`limite diário (US$ ${rules.maxPerDayUsd}) atingido`);
    if (reasons.length || price == null || !seen) { out.push({ ...base, state: "descartado", reasons }); continue; }
    const shares = rules.stakeUsd / (price + takerFee(price));
    perMatch.set(m, (perMatch.get(m) ?? 0) + rules.stakeUsd);
    perDay.set(d, (perDay.get(d) ?? 0) + rules.stakeUsd);
    const prev = open.get(key) ?? { shares: 0, cost: 0 };
    open.set(key, { shares: prev.shares + shares, cost: prev.cost + rules.stakeUsd });
    const result = ctx.official?.[key] ?? resolvedFromFills(f.conditionId, f.outcomeIndex, ctx.marketFills) ?? "pending";
    out.push({ ...base, state: "simulado", reasons: ["dentro das regras"], price, priceAt: seen.at, delaySec: Math.round((seen.at - f.ts) / 1000),
      shares, costUsd: rules.stakeUsd, result, profitUsd: result === "pending" ? null : result === "won" ? shares - rules.stakeUsd : -rules.stakeUsd });
  }
  return out;
}

export interface CopySummary { copies: number; skipped: number; missed: number; settled: number; stakedUsd: number; profitUsd: number; roi: number | null; meanDelaySec: number | null }

export function summarizeCopies(ds: CopyDecision[]): CopySummary {
  const copies = ds.filter((d) => d.state === "simulado");
  // An exit settles its copied entries: count each entry once, by the exit when there is one.
  const exits = ds.filter((d) => d.state === "saida_simulada");
  const exitedKeys = new Set(exits.map((e) => e.source.conditionId + "|" + e.source.outcomeIndex));
  const settledEntries = copies.filter((c) => c.result !== "pending" && !exitedKeys.has(c.source.conditionId + "|" + c.source.outcomeIndex));
  const profit = settledEntries.reduce((s, c) => s + (c.profitUsd ?? 0), 0) + exits.reduce((s, e) => s + (e.profitUsd ?? 0), 0);
  const staked = settledEntries.reduce((s, c) => s + (c.costUsd ?? 0), 0) + exits.reduce((s, e) => s + (e.costUsd ?? 0), 0);
  const delays = copies.map((c) => c.delaySec).filter((x): x is number => x != null);
  return {
    copies: copies.length,
    skipped: ds.filter((d) => d.state === "descartado").length,
    missed: ds.filter((d) => d.state === "descartado" && d.reasons.some((r) => r.includes("oportunidade perdida"))).length,
    settled: settledEntries.length + exits.length,
    stakedUsd: staked,
    profitUsd: profit,
    roi: staked > 0 ? profit / staked : null,
    meanDelaySec: delays.length ? delays.reduce((s, x) => s + x, 0) / delays.length : null,
  };
}

/** Real-order eligibility. Every reason is shown; none can be overridden from the interface. */
export function realTradingBlockers(x: { geoblocked: boolean | null; country: string | null; accountConnected: boolean }): string[] {
  const out: string[] = [];
  if (x.geoblocked === true) out.push(`A Polymarket bloqueia abrir posições a partir da sua região${x.country ? " (" + x.country + ")" : ""}.`);
  if (x.geoblocked === null) out.push("Não foi possível confirmar a sua região na Polymarket.");
  if (x.country === "BR") out.push("O Brasil é 'close-only' na Polymarket, também pela API: só é possível fechar posições.");
  if (!REAL_TRADING_ENABLED) out.push("Execução real indisponível.");
  if (!x.accountConnected) out.push("Nenhuma conta conectada.");
  return out;
}
