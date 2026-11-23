/**
 * On-chain Polymarket fills (CLOB V2 exchanges on Polygon), decoded from raw `OrderFilled` logs (owner 2026-11-23:
 * real time instead of the ~4 min Data API lag). Pure. Every participant appears once as the `maker` of its own
 * order (a taker's own order is logged with taker = the exchange), so one log = one wallet's fill, never double.
 * Verified against a stored Data API trade (tx 0xe1181e…, wallet 0x6a6a…, SELL 1157.69 @ 0.999).
 *
 * event OrderFilled(bytes32 indexed orderHash, address indexed maker, address indexed taker, uint8 side,
 *   uint256 tokenId, uint256 makerAmountFilled, uint256 takerAmountFilled, uint256 fee, bytes32, bytes32)
 * side 0 = BUY (maker pays collateral, receives tokens), 1 = SELL. Amounts have 6 decimals.
 */
export const ORDER_FILLED_V2_TOPIC = "0xd543adfd945773f1a62f74f0ee55a5e3b9b1a28262980ba90b1a89f2ea84d8ee";
/** CLOB V2 exchange contracts (from @polymarket/clob-client-v2 config). */
export const POLYMARKET_V2_EXCHANGES = [
  "0xe111180000d2663c0091e4f400237545b87b996b",
  "0xe2222d279d744050d28e00520010520000310f59",
  "0xe3333700ca9d93003f00f0f71f8515005f6c00aa",
] as const;

export interface RawLog {
  address: string;
  topics: string[];
  data: string;
  transactionHash: string;
  logIndex: string | number;
  blockNumber: string | number;
  blockTimestamp?: string | number | null;
}

export interface LiveFill {
  txHash: string;
  logIndex: number;
  blockNumber: number;
  blockTime: number | null;
  exchange: string;
  wallet: string;
  side: "BUY" | "SELL";
  tokenId: string;
  size: number;
  usd: number;
  price: number;
  feeUsd: number;
}

const num = (v: string | number | null | undefined) => (typeof v === "number" ? v : v ? Number(BigInt(v)) : NaN);
const HEX = /^0x[0-9a-fA-F]*$/;

export function decodeOrderFilled(log: RawLog): LiveFill | null {
  const exchange = String(log.address ?? "").toLowerCase();
  if (!(POLYMARKET_V2_EXCHANGES as readonly string[]).includes(exchange)) return null;
  if (!Array.isArray(log.topics) || log.topics.length !== 4 || String(log.topics[0]).toLowerCase() !== ORDER_FILLED_V2_TOPIC) return null;
  if (!HEX.test(log.data ?? "") || (log.data.length - 2) % 64 !== 0 || log.data.length - 2 < 64 * 5) return null;
  if (!/^0x[0-9a-fA-F]{64}$/.test(log.transactionHash ?? "")) return null;
  const words = Array.from({ length: (log.data.length - 2) / 64 }, (_, i) => BigInt("0x" + log.data.slice(2 + i * 64, 2 + (i + 1) * 64)));
  const [sideW, tokenW, makerAmt, takerAmt, feeW] = words as [bigint, bigint, bigint, bigint, bigint];
  if (sideW !== 0n && sideW !== 1n) return null;
  const side = sideW === 0n ? "BUY" : "SELL";
  const tokens = Number(side === "BUY" ? takerAmt : makerAmt) / 1e6;
  const usd = Number(side === "BUY" ? makerAmt : takerAmt) / 1e6;
  if (!(tokens > 0) || !(usd > 0)) return null;
  const price = usd / tokens;
  if (!(price > 0 && price <= 1.0001)) return null;
  return {
    txHash: log.transactionHash.toLowerCase(),
    logIndex: num(log.logIndex),
    blockNumber: num(log.blockNumber),
    blockTime: log.blockTimestamp != null ? num(log.blockTimestamp) * 1000 : null,
    exchange,
    wallet: ("0x" + String(log.topics[2]).slice(-40)).toLowerCase(),
    side,
    tokenId: tokenW.toString(),
    size: Math.round(tokens * 1e6) / 1e6,
    usd: Math.round(usd * 1e6) / 1e6,
    price: Math.round(price * 1e6) / 1e6,
    feeUsd: Number(feeW) / 1e6,
  };
}
