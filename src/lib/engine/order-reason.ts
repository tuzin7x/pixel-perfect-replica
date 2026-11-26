/**
 * Order refusals in plain Portuguese (owner 2026-11-26: "erros técnicos traduzidos para linguagem natural, mantendo os
 * detalhes técnicos disponíveis separadamente"). Polymarket/CLOB answers come in English and in code words; the page
 * shows `text` and keeps the original as `tech` (tooltip / details). Pure; display only.
 */
export interface OrderReason { text: string; tech: string | null }

const RULES: [RegExp, string][] = [
  [/deposit wallet|maker address not allowed/i, "A Polymarket pediu para esta conta assinar como carteira de depósito. O robô troca o tipo de assinatura e reenvia sozinho; se repetir, entre uma vez na Polymarket com essa conta."],
  [/not enough balance|insufficient (balance|funds)|balance.*(too low|insufficient)/i, "Saldo insuficiente na Polymarket para esta ordem."],
  [/allowance/i, "A carteira ainda não autorizou a Polymarket a usar o saldo. Faça uma aposta pelo site da Polymarket uma vez para liberar."],
  [/geoblock|restricted|region|not available in your (country|region)/i, "A Polymarket bloqueia ordens do país em que o servidor está. Nada foi enviado."],
  [/min(imum)? (order )?size|size.*(too small|below)/i, "Valor abaixo do mínimo que a Polymarket aceita para este mercado."],
  [/tick size|invalid price|price.*(out of range|invalid)/i, "Preço fora dos passos aceitos pelo mercado (o centavo não bate)."],
  [/market (is )?(closed|not active|resolved)|orderbook.*(closed|not exist)|not accepting orders/i, "O mercado já fechou para novas ordens."],
  [/no (orders|liquidity)|could not (be )?(fully )?filled|FOK|fill.?or.?kill|no match/i, "Não havia oferta suficiente nesse preço; nada foi comprado."],
  [/timeout|timed out|ETIMEDOUT|ECONNRESET|fetch failed|network/i, "A Polymarket não respondeu a tempo. Nada foi cobrado; tente de novo."],
  [/nonce|signature|invalid (api )?key|unauthorized|401|403/i, "A assinatura da ordem foi recusada. Confira se a chave da carteira é a da conta conectada."],
  [/rate limit|429|too many requests/i, "Muitas ordens em pouco tempo; a Polymarket pediu para esperar."],
  [/daily limit|limit reached/i, "Limite de valor atingido (por ordem ou por dia)."],
];

/** Plain text for a stored order reason; the raw text stays in `tech` when it was translated. */
export function friendlyOrderReason(raw: string | null | undefined): OrderReason {
  const s = String(raw ?? "").trim();
  if (!s) return { text: "", tech: null };
  for (const [re, text] of RULES) if (re.test(s)) return { text, tech: s };
  // Already Portuguese (our own reasons) or unknown: shown as is.
  return { text: s, tech: null };
}
