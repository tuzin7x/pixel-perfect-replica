/**
 * 7x Wallet Tracker (Etapa 2B.1) — read-only monitoring of public Polymarket trades.
 *
 * Server-side only. Uses the public Data API v2:
 *   GET /v2/trades?user=<addr>&condition=<id>&limit=100&cursor=<cursor>
 *   GET /v2/activity?user=<addr>&limit=100&cursor=<cursor>
 *   GET /v2/positions?user=<addr>&limit=100&cursor=<cursor>
 *   GET /v2/status
 *
 * Nothing here writes to the database, to a prediction model, or to any ledger.
 * Every returned row carries provenance (source_id, source_url, fetched_at) per R08.
 *
 * Verified on 2026-11-21 against the public Data API:
 *   - `user=` filters by wallet (a zero address returns HTTP 400).
 *   - `wallet=` and `proxy_wallet=` do NOT filter (verified: a zero address returns trades from any wallet).
 *   - `market=` returns HTTP 400 (invalid parameter).
 *   - Pagination is cursor-based (`pagination.next_cursor`, base64), not offset-based.
 *   - `taker_only=true` was tested on a CLOSED market: it removed no trades (50 == 50).
 *     Its behaviour on live markets with maker/taker order flow is NOT VERIFIED.
 */
export const WALLET_TRACKER_VERSION = "2b1-prototype" as const;

export const DATA_API_BASE = "https://data-api.polymarket.com/v2" as const;
export const GAMMA_API_BASE = "https://gamma-api.polymarket.com" as const;

export const TRADES_ENDPOINT = `${DATA_API_BASE}/trades` as const;
export const ACTIVITY_ENDPOINT = `${DATA_API_BASE}/activity` as const;
export const POSITIONS_ENDPOINT = `${DATA_API_BASE}/positions` as const;
export const STATUS_ENDPOINT = `${DATA_API_BASE}/status` as const;

export const DEFAULT_LIMIT = 100;
export const MAX_LIMIT = 100;
export const DEFAULT_TIMEOUT_MS = 30_000;
export const DEFAULT_MAX_PAGES = 50;
export const DEFAULT_RETRY_ATTEMPTS = 3;
export const DEFAULT_RETRY_BACKOFF_MS = 1_000;
export const MAX_RETRY_BACKOFF_MS = 30_000;
export const STALE_DATA_AGE_MS = 300_000; // 5 min: data older than this is not usable for live tracking

const ETH_ADDRESS_REGEX = /^0x[0-9a-fA-F]{40}$/;

/**
 * Valida um endereço Ethereum no formato 0x seguido de exatamente 40 caracteres hexadecimais.
 * @param address - O endereço a ser validado
 * @returns true se o endereço for válido, false caso contrário
 */
export function validateWalletAddress(address: string): boolean {
  return ETH_ADDRESS_REGEX.test(address);
}

/**
 * Valida um Condition ID da Polymarket (bytes32 em hex: 0x + 64 caracteres hexadecimais).
 * @param conditionId - O Condition ID a ser validado
 * @returns true se o ID for válido, false caso contrário
 */
export function validateConditionId(conditionId: string): boolean {
  return /^0x[0-9a-fA-F]{64}$/.test(conditionId);
}

/**
 * Valida um Token ID da Polymarket.
 * A API v2 retorna token_id como string decimal (ex: "123456789012345678901234567890")
 * ou como bytes32 hex (0x + 64 hex chars). Aceita ambos os formatos.
 * @param tokenId - O Token ID a ser validado
 * @returns true se o ID for válido, false caso contrário
 */
export function validateTokenId(tokenId: string): boolean {
  // Formato bytes32 hex: 0x + 64 hex chars
  if (/^0x[0-9a-fA-F]{64}$/.test(tokenId)) {
    return true;
  }
  // Formato decimal: apenas dígitos, pelo menos 1 caractere
  if (/^\d+$/.test(tokenId)) {
    return true;
  }
  return false;
}

/**
 * Tipos de resposta da Polymarket Data API v2.
 * Baseado em verificação real contra a API em 2026-11-21.
 * Campos confirmados: proxy_wallet, side, token_id, condition_id, size, price, timestamp, outcome, outcome_index, transaction_hash
 */

export interface TradeRecord {
  id: string;
  proxy_wallet: string;
  condition_id: string;
  token_id: string;
  size: string;
  price: string;
  side: "BUY" | "SELL";
  timestamp: string; // ISO 8601
  outcome: string;
  outcome_index: number;
  transaction_hash: string;
  // Campos opcionais que a API pode retornar
  fee?: string | undefined;
  maker?: string | undefined;
  taker?: string | undefined;
  block_number?: number | undefined;
  log_index?: number | undefined;
}

export interface ActivityRecord {
  id: string;
  user: string;
  type: "trade" | "deposit" | "withdrawal" | "transfer" | "order";
  condition_id: string;
  token_id: string;
  price?: string;
  size?: string;
  side?: "BUY" | "SELL";
  fee?: string;
  timestamp: string;
  transaction_hash: string;
  block_number?: number;
  log_index?: number;
}

export interface PositionRecord {
  user: string;
  condition_id: string;
  token_id: string;
  size: string;
  avg_price: string;
  current_price: string;
  unrealized_pnl: string;
  realized_pnl: string;
  updated_at: string;
}

export interface ApiResponse<T> {
  data: T[];
  pagination?: {
    next_cursor: string | null;
    limit: number;
    count: number;
  };
}

/**
 * Calculates observed latency between trade timestamp and receipt time.
 * Returns null if either timestamp is invalid.
 */
export function calculateLatency(tradeTimestamp: string, receivedAt: string): number | null {
  const tradeTime = Date.parse(tradeTimestamp);
  const recvTime = Date.parse(receivedAt);
  if (Number.isNaN(tradeTime) || Number.isNaN(recvTime)) {
    return null;
  }
  return recvTime - tradeTime;
}

/**
 * Parseia e valida a resposta de trades da Polymarket Data API v2.
 * Apenas mantém campos que a API realmente retorna (verificado em 2026-11-21).
 * @param raw - Resposta bruta da API (json())
 * @returns Array de TradeRecord validados
 * @throws Error se a estrutura da resposta for inválida
 */
export function parseTradesResponse(raw: unknown): TradeRecord[] {
  if (!raw || typeof raw !== "object") {
    throw new Error("Resposta inválida: não é um objeto");
  }

  const response = raw as { data?: unknown; pagination?: unknown };

  if (!Array.isArray(response.data)) {
    throw new Error("Resposta inválida: campo 'data' ausente ou não é array");
  }

  const trades: TradeRecord[] = [];

  for (const item of response.data) {
    if (!item || typeof item !== "object") {
      continue; // ignora itens inválidos
    }

    const trade = item as Record<string, unknown>;

    // Campos OBRIGATÓRIOS confirmados pela API real
    // A API v2 real não devolve "id" e manda size/price como número e timestamp em segundos Unix
    // (verificado em 2026-11-21); são normalizados abaixo.
    const requiredFields = [
      "proxy_wallet",
      "condition_id",
      "token_id",
      "size",
      "price",
      "side",
      "timestamp",
      "outcome",
      "outcome_index",
      "transaction_hash",
    ] as const;

    let valid = true;
    for (const field of requiredFields) {
      if (!(field in trade) || trade[field] === undefined || trade[field] === null) {
        valid = false;
        break;
      }
    }

    if (!valid) {
      continue;
    }

    // Valida side (BUY/SELL - maiúsculo conforme API real)
    if (trade.side !== "BUY" && trade.side !== "SELL") {
      continue;
    }

    // Valida condition_id (bytes32 hex)
    if (!validateConditionId(trade.condition_id as string)) {
      continue;
    }

    // Valida token_id (decimal ou bytes32 hex)
    if (!validateTokenId(trade.token_id as string)) {
      continue;
    }

    // Valida proxy_wallet (endereço Ethereum)
    if (!validateWalletAddress(trade.proxy_wallet as string)) {
      continue;
    }

    // Valida transaction_hash (formato 0x + 64 hex)
    const txHash = trade.transaction_hash as string;
    if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) {
      continue;
    }

    // Valida outcome_index (número não-negativo)
    const outcomeIndex = trade.outcome_index as number;
    if (typeof outcomeIndex !== "number" || outcomeIndex < 0 || !Number.isInteger(outcomeIndex)) {
      continue;
    }

    const timestamp = normalizeTradeTimestamp(trade.timestamp);
    const size = normalizeDecimal(trade.size);
    const price = normalizeDecimal(trade.price);
    if (!timestamp || !size || !price) continue;

    // Constrói o TradeRecord válido
    trades.push({
      id: typeof trade.id === "string" && trade.id
        ? trade.id
        : `${txHash}:${trade.token_id as string}:${trade.side as string}:${outcomeIndex}`,
      proxy_wallet: trade.proxy_wallet as string,
      condition_id: trade.condition_id as string,
      token_id: trade.token_id as string,
      size,
      price,
      side: trade.side as "BUY" | "SELL",
      timestamp,
      outcome: trade.outcome as string,
      outcome_index: outcomeIndex,
      transaction_hash: txHash,
      // Campos opcionais (inclui se presentes)
      fee: trade.fee as string | undefined,
      maker: trade.maker as string | undefined,
      taker: trade.taker as string | undefined,
      block_number: trade.block_number as number | undefined,
      log_index: trade.log_index as number | undefined,
    });
  }

  return trades;
}

/** Timestamp da API (segundos Unix, milissegundos ou ISO) em ISO 8601; inválido = null. */
export function normalizeTradeTimestamp(raw: unknown): string | null {
  let ms: number;
  if (typeof raw === "number" || (typeof raw === "string" && /^\d+(\.\d+)?$/.test(raw))) {
    const n = Number(raw);
    ms = n < 1e12 ? n * 1000 : n;
  } else if (typeof raw === "string") {
    ms = Date.parse(raw);
  } else return null;
  return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null;
}

/** Número decimal da API (número ou texto) em texto; não finito ou negativo = null. */
export function normalizeDecimal(raw: unknown): string | null {
  const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : NaN;
  return Number.isFinite(n) && n >= 0 ? String(raw) : null;
}
