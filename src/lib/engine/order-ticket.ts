/**
 * Order ticket preview (7x NEXT, simulation only). Pure: walks the public CLOB asks of one outcome token for a
 * buy of `stakeUsd` and says exactly what such an order would cost and pay. Nothing here can send an order
 * (`REAL_TRADING_ENABLED` is false; Polymarket is close-only for Brazil, API included).
 * Money is handled in integer micro-units (1e-6) to avoid floating point drift in quantity and price.
 */
export interface BookLevel { price: number; size: number }
export const FEE_RATE = 0.05;
const MICRO = 1_000_000;
const toMicro = (x: number) => Math.round(x * MICRO);
const fromMicro = (x: number) => x / MICRO;

export interface TicketPreview {
  bestAsk: number | null;
  bestBid: number | null;
  spread: number | null;
  shares: number;
  avgPrice: number | null;
  feeUsd: number;
  costUsd: number;
  payoutUsd: number;
  profitIfWinUsd: number;
  unfilledUsd: number;
  slippage: number | null;
  levelsUsed: number;
  warnings: string[];
}

/** Normalizes a raw CLOB book (strings, any order) into asks ascending and bids descending. */
export function normalizeBook(raw: { asks?: { price: string | number; size: string | number }[]; bids?: { price: string | number; size: string | number }[] }) {
  const clean = (xs: { price: string | number; size: string | number }[] = []) =>
    xs.map((l) => ({ price: Number(l.price), size: Number(l.size) })).filter((l) => l.price > 0 && l.price < 1 && l.size > 0);
  return { asks: clean(raw.asks).sort((a, b) => a.price - b.price), bids: clean(raw.bids).sort((a, b) => b.price - a.price) };
}

export function ticketPreview(asks: BookLevel[], bids: BookLevel[], stakeUsd: number, opts: { maxPrice?: number | undefined; minOrderSize?: number | undefined } = {}): TicketPreview {
  const warnings: string[] = [];
  const bestAsk = asks[0]?.price ?? null;
  const bestBid = bids[0]?.price ?? null;
  const spread = bestAsk != null && bestBid != null ? bestAsk - bestBid : null;
  let budget = toMicro(Math.max(0, stakeUsd));
  let sharesMicro = 0, notionalMicro = 0, feeMicro = 0, levels = 0;
  for (const l of asks) {
    if (budget <= 0) break;
    if (opts.maxPrice != null && l.price > opts.maxPrice + 1e-12) { warnings.push(`Preço máximo de ${Math.round(opts.maxPrice * 100)}¢ atingido: o restante não seria comprado.`); break; }
    // Cost per share including the taker fee at this level.
    const unitMicro = toMicro(l.price) + toMicro(FEE_RATE * l.price * (1 - l.price));
    const affordable = Math.floor((budget / unitMicro) * MICRO); // shares in micro-units (no 2^53 overflow)
    const take = Math.min(affordable, toMicro(l.size));
    if (take <= 0) break;
    const notional = Math.round((take * toMicro(l.price)) / MICRO);
    const fee = Math.round((take * toMicro(FEE_RATE * l.price * (1 - l.price))) / MICRO);
    sharesMicro += take; notionalMicro += notional; feeMicro += fee; budget -= notional + fee; levels++;
    if (take < toMicro(l.size)) break; // the stake ran out inside this level
  }
  const shares = fromMicro(sharesMicro);
  const costUsd = fromMicro(notionalMicro + feeMicro);
  const avgPrice = sharesMicro ? notionalMicro / sharesMicro : null;
  const unfilledUsd = Math.max(0, stakeUsd - costUsd);
  if (!asks.length) warnings.push("Sem ofertas de venda no livro: não há como comprar agora.");
  else if (unfilledUsd > 0.01 && !warnings.length) warnings.push(`Liquidez insuficiente: só ${costUsd.toFixed(2)} de ${stakeUsd.toFixed(2)} dólares seriam executados.`);
  if (opts.minOrderSize != null && sharesMicro > 0 && shares < opts.minOrderSize) warnings.push(`Abaixo do tamanho mínimo de ordem (${opts.minOrderSize} cotas).`);
  if (spread != null && spread > 0.05) warnings.push(`Spread largo (${Math.round(spread * 100)}¢): o preço pode mudar muito entre compra e venda.`);
  if (bestAsk != null && bestAsk >= 0.97) warnings.push("Mercado praticamente decidido (preço ≥ 97¢).");
  return {
    bestAsk, bestBid, spread, shares, avgPrice, feeUsd: fromMicro(feeMicro), costUsd, payoutUsd: shares, profitIfWinUsd: shares - costUsd,
    unfilledUsd, slippage: avgPrice != null && bestAsk != null ? avgPrice - bestAsk : null, levelsUsed: levels, warnings,
  };
}
