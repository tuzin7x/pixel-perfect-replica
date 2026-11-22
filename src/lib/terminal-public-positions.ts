/** Public Polymarket Data API v2 position snapshot.
 * A current holding is NOT proof of holdings at the time of a prior trade.
 * Never use this model to infer historic P&L, insider activity or complete
 * inventory from the collector's sampled fills.
 */
const ADDRESS = /^0x[0-9a-f]{40}$/i;
const CONDITION = /^0x[0-9a-f]{64}$/i;
const TOKEN = /^(?:[0-9]{1,100}|0x[0-9a-f]{64})$/i;
export type PublicPosition = {
  outcomeIndex: number;
  outcome: string | null;
  tokenId: string;
  currentShares: number;
  currentValueUsd: number | null;
  status: string | null;
  redeemable: boolean | null;
};
export type PublicPositionSnapshot = {
  wallet: string;
  conditionId: string;
  checkedAt: string;
  status: "complete" | "partial";
  positions: PublicPosition[];
  pagesRead: number;
  reason: string | null;
};
export type PublicPositionContext = {
  kind: "dual_holdings" | "bought_only" | "sold_only" | "neither" | "inconclusive" | "redeemable";
  soldShares: number | null;
  boughtShares: number | null;
  soldOutcome: string | null;
  boughtOutcome: string | null;
  detail: string;
};

const num = (raw: unknown): number | null => {
  if (typeof raw !== "number" && typeof raw !== "string") return null;
  if (typeof raw === "string" && !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 && value <= 1e15 ? value : null;
};

export function validatePublicPositionInput(raw: { wallet: string; conditionId: string }) {
  if (!raw || typeof raw.wallet !== "string" || !ADDRESS.test(raw.wallet) ||
    typeof raw.conditionId !== "string" || !CONDITION.test(raw.conditionId))
    throw new Error("Carteira ou condition ID inválido.");
  return { wallet: raw.wallet.toLowerCase(), conditionId: raw.conditionId.toLowerCase() };
}

export function parsePublicPositionPage(
  raw: unknown, wallet: string, conditionId: string,
): { positions: PublicPosition[]; hasMore: boolean; cursor: string | null; incomplete: boolean } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("positions_invalid_envelope");
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.data) || obj.data.length > 1000 ||
      !obj.pagination || typeof obj.pagination !== "object" ||
      Array.isArray(obj.pagination)) throw new Error("positions_invalid_envelope");
  const page = obj.pagination as Record<string, unknown>;
  if (typeof page.has_more !== "boolean" ||
      (page.next_cursor != null && (typeof page.next_cursor !== "string" || page.next_cursor.length > 4096)))
    throw new Error("positions_invalid_pagination");
  const hasMore = page.has_more;
  const cursor = typeof page.next_cursor === "string" ? page.next_cursor : null;
  let incomplete = hasMore && (!cursor || !cursor.length);
  const positions: PublicPosition[] = [];
  for (const rawRow of obj.data) {
    if (!rawRow || typeof rawRow !== "object" || Array.isArray(rawRow)) {
      incomplete = true; continue;
    }
    const row = rawRow as Record<string, unknown>;
    const index = row.outcome_index;
    const size = num(row.current_size);
    const tokenId = row.token_id;
    const rowWallet = row.proxy_wallet;
    const rowCondition = row.condition_id;
    if (typeof rowWallet !== "string" || rowWallet.toLowerCase() !== wallet ||
      typeof rowCondition !== "string" || rowCondition.toLowerCase() !== conditionId ||
      !Number.isSafeInteger(index) || (index as number) < 0 || (index as number) >= 999 ||
      typeof tokenId !== "string" || !TOKEN.test(tokenId) || size == null) {
      incomplete = true; continue;
    }
    const outcome = typeof row.outcome === "string" && row.outcome.trim().length > 0 &&
      row.outcome.length <= 150 ? row.outcome.trim() : null;
    const redeemable = typeof row.redeemable === "boolean" ? row.redeemable : null;
    const status = typeof row.status === "string" && row.status.length <= 40 ? row.status : null;
    if (redeemable === null || status === null || outcome === null) incomplete = true;
    positions.push({
      outcomeIndex: index as number,
      outcome,
      tokenId: tokenId.toLowerCase(),
      currentShares: size,
      currentValueUsd: num(row.current_value),
      status,
      redeemable,
    });
  }
  return { positions, hasMore, cursor, incomplete };
}

/** This is a CURRENT snapshot only; it must not overwrite the historical
 * 'sell then buy' observation. The word hedge is a hypothesis, not a verdict.
 */
export function interpretPublicPositionSnapshot(
  snapshot: PublicPositionSnapshot, soldIndex: number, boughtIndex: number,
): PublicPositionContext {
  const inconclusive = (detail: string): PublicPositionContext => ({
    kind: "inconclusive", soldShares: null, boughtShares: null,
    soldOutcome: null, boughtOutcome: null, detail,
  });
  if (snapshot.status !== "complete") return inconclusive("Consulta parcial: não é possível afirmar a exposição atual.");
  if (!Number.isSafeInteger(soldIndex) || !Number.isSafeInteger(boughtIndex) ||
      soldIndex < 0 || boughtIndex < 0 || soldIndex === boughtIndex)
    return inconclusive("Índices dos resultados não verificados.");
  const rows = snapshot.positions;
  if (rows.some(p => p.redeemable === true || p.status !== "OPEN")) {
    return { ...inconclusive("Há posições liquidadas/resgatáveis no recorte; não inferir hedge ou inversão ativa."), kind: "redeemable" };
  }
  const sum = (index: number) => rows.filter(row => row.outcomeIndex === index)
    .reduce((v, row) => v + row.currentShares, 0);
  const soldShares = sum(soldIndex), boughtShares = sum(boughtIndex);
  if (![soldShares, boughtShares].every(v => Number.isFinite(v) && v >= 0 && v <= 1e15))
    return inconclusive("Quantidades inconsistentes na API.");
  const name = (index: number) => rows.find(row => row.outcomeIndex === index)?.outcome ?? null;
  const kind = soldShares > 0 && boughtShares > 0 ? "dual_holdings"
    : soldShares > 0 ? "sold_only" : boughtShares > 0 ? "bought_only" : "neither";
  const detail = kind === "dual_holdings"
    ? "Mantém cotas dos dois resultados nesta consulta. Hedge é uma possibilidade, não uma conclusão."
    : kind === "sold_only"
      ? "Mantém cotas apenas do resultado anteriormente vendido nesta consulta."
      : kind === "bought_only"
        ? "Mantém cotas apenas do resultado posteriormente comprado nesta consulta."
        : "A fonte não retornou posições abertas para estes resultados. Mercados inativos ou eventos fora da cobertura podem estar ausentes; não comprova posição encerrada.";
  return { kind, soldShares, boughtShares, soldOutcome: name(soldIndex), boughtOutcome: name(boughtIndex), detail };
}
