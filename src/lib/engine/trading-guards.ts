/**
 * Guards of every real order (7x NEXT seções 10-12; dona 2026-11-23: conta na Colômbia, US$ 10 por ordem, US$ 50 por
 * dia, copytrade automático dentro dos limites). Pure. An order is sent only when EVERY check passes; the reasons are
 * stored with the order. Money in integer cents. Never sizes from the copied wallet's order (seção 11).
 */
export interface TradingSettings {
  maxOrderCents: number;
  maxDayCents: number;
  maxPrice: number;
  maxSignalAgeS: number;
  copyMinSourceUsd: number;
  maxPriceDrift: number;
}
export interface GuardInput {
  realTrading: boolean;
  copytradeReal: boolean;
  secretsOk: boolean;
  /** Server location check against Polymarket's own geoblock endpoint (null = could not check). */
  geo: { blocked: boolean | null; country: string | null };
  settings: TradingSettings;
  spentTodayCents: number;
  amountCents: number;
  side: "BUY" | "SELL";
  limitPrice: number;
  /** Best ask (BUY) or best bid (SELL) right now; null = empty book. */
  bestPrice: number | null;
  source: "manual" | "copytrade";
  /** Copytrade: age of the copied fill and its price. */
  signalAgeS?: number | null;
  sourcePrice?: number | null;
  sourceUsd?: number | null;
}
export interface GuardResult {
  ok: boolean;
  reasons: string[];
}

export function guardOrder(g: GuardInput): GuardResult {
  const r: string[] = [];
  const s = g.settings;
  if (!g.realTrading) r.push("Ordens reais desligadas em Ajustes.");
  if (g.source === "copytrade" && !g.copytradeReal) r.push("Copytrade real desligado em Ajustes.");
  if (!g.secretsOk)
    r.push(
      "Carteira não configurada no servidor (segredos POLYMARKET_PRIVATE_KEY e POLYMARKET_FUNDER_ADDRESS).",
    );
  if (g.geo.blocked === true)
    r.push(
      `A Polymarket bloqueia novas ordens a partir de onde o servidor está (${g.geo.country ?? "país desconhecido"}).`,
    );
  if (g.geo.blocked === null)
    r.push("Não foi possível confirmar o país pela Polymarket; ordem não enviada.");
  if (!Number.isInteger(g.amountCents) || g.amountCents <= 0) r.push("Valor inválido.");
  // Size and price limits bind the automatic copies only; a manual bet is the owner's own decision of any size
  // (owner 2026-11-24: "tira o limite"). The day budget counts copies only.
  if (g.source === "copytrade") {
    if (g.amountCents > s.maxOrderCents)
      r.push(`Acima do limite por ordem (US$ ${(s.maxOrderCents / 100).toFixed(2)}).`);
    if (g.spentTodayCents + g.amountCents > s.maxDayCents)
      r.push(
        `Passaria do limite do dia (US$ ${(s.maxDayCents / 100).toFixed(2)}; já usados US$ ${(g.spentTodayCents / 100).toFixed(2)}).`,
      );
  }
  if (!(g.limitPrice > 0 && g.limitPrice < 1)) r.push("Preço limite inválido.");
  if (g.source === "copytrade" && g.side === "BUY" && g.limitPrice > s.maxPrice)
    r.push(`Preço acima do máximo permitido (${Math.round(s.maxPrice * 100)}¢).`);
  if (g.bestPrice == null) r.push("Livro sem ofertas agora.");
  else if (g.side === "BUY" && g.bestPrice > g.limitPrice + 1e-9)
    r.push(
      `Melhor oferta ${Math.round(g.bestPrice * 100)}¢ acima do preço limite ${Math.round(g.limitPrice * 100)}¢.`,
    );
  else if (g.side === "SELL" && g.bestPrice < g.limitPrice - 1e-9)
    r.push(
      `Melhor compra ${Math.round(g.bestPrice * 100)}¢ abaixo do preço mínimo ${Math.round(g.limitPrice * 100)}¢.`,
    );
  if (g.source === "copytrade") {
    if (g.signalAgeS == null || g.signalAgeS > s.maxSignalAgeS)
      r.push(`Sinal velho demais (limite ${s.maxSignalAgeS} s).`);
    if (g.sourceUsd == null || g.sourceUsd < s.copyMinSourceUsd)
      r.push(`Operação original abaixo de US$ ${s.copyMinSourceUsd}.`);
    if (
      g.sourcePrice != null &&
      g.bestPrice != null &&
      g.side === "BUY" &&
      g.bestPrice - g.sourcePrice > s.maxPriceDrift + 1e-9
    )
      r.push(
        `O preço já andou ${Math.round((g.bestPrice - g.sourcePrice) * 100)}¢ desde a carteira original (limite ${Math.round(s.maxPriceDrift * 100)}¢).`,
      );
  }
  return { ok: r.length === 0, reasons: r };
}

/** Day bucket in UTC for the daily limit. */
export const dayStartUtc = (now: number) => {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
};

/** Map the CLOB response to our order state. */
export function statusFromResponse(
  res: { success?: boolean; errorMsg?: string; status?: string; error?: string } | null | undefined,
): "filled" | "partially_filled" | "submitted" | "rejected" | "cancelled" {
  if (!res || res.error || res.success === false || (res.errorMsg && res.errorMsg.length > 0))
    return "rejected";
  const st = String(res.status ?? "").toLowerCase();
  if (st === "matched") return "filled";
  if (st === "unmatched") return "cancelled"; // FAK with nothing filled
  if (st === "live" || st === "delayed") return "submitted";
  return "submitted";
}
