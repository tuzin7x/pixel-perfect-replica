/** Bounded, read-only observation of a small CS2 market sample from public
 * Polymarket Data API v2. This does not persist, replay, score, or monitor
 * unattended. It must never be shown as complete/live collector coverage.
 */
import { fetchTradesByCondition, walletEngineTradeKey } from "./polymarket/wallet-engine";
import { loadActiveCs2Markets } from "./wallet-sync.server";
import { selectRotatingWalletMarkets } from "./polymarket/wallet-market-rotation";
import { fetchTerminalMarketIdentities, type TerminalMarketIdentity } from "./terminal-market-identity.server";
import { DEFAULT_LARGE_TRADE_USD } from "@/features/terminal/lib/terminal-large-movements";

export type TerminalPublicFill = {
  key: string;
  wallet: string;
  conditionId: string;
  tokenId: string;
  outcome: string;
  outcomeIndex: number;
  side: "BUY" | "SELL";
  size: number;
  price: number;
  valueUsd: number;
  at: string;
  transactionHash: string;
};
export type TerminalLiveSourceSnapshot = {
  status: "observed" | "partial" | "no_active_markets";
  checkedAt: string;
  conditionIds: string[];
  markets: TerminalMarketIdentity[];
  fills: TerminalPublicFill[];
  errors: string[];
  marketsChecked: number;
  marketsIncomplete: number;
  sampling: "five_markets_first_page_only";
};
const PAGE_MARKETS = 5;
const MAX_VISIBLE = 20;
const MIN_USD = DEFAULT_LARGE_TRADE_USD;
const SOURCE_TIMEOUT_MS = 12_000;
const CACHE_MS = 12_000;
let cache: { at: number; data: TerminalLiveSourceSnapshot } | null = null;
let inflight: Promise<TerminalLiveSourceSnapshot> | null = null;

const numeric = (value: unknown): number | null => {
  const x = typeof value === "number" || typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(x) && x >= 0 ? x : null;
};
export function summarizePublicFill(item: {
  id: string;
  transaction_hash: string; proxy_wallet: string; condition_id: string; outcome: string;
  outcome_index: number; side: "BUY" | "SELL"; size: string; price: string; timestamp: string;
  token_id: string;
}): TerminalPublicFill | null {
  const size = numeric(item.size), price = numeric(item.price);
  if (size == null || size <= 0 || price == null || price <= 0 || price >= 1 ||
      (item.side !== "BUY" && item.side !== "SELL") ||
      (item.outcome_index !== 0 && item.outcome_index !== 1)) return null;
  const amount = size * price;
  if (!Number.isFinite(amount) || amount < MIN_USD) return null;
  if (!/^0x[0-9a-f]{40}$/i.test(item.proxy_wallet) ||
      !/^0x[0-9a-f]{64}$/i.test(item.condition_id) ||
      !/^0x[0-9a-f]{64}$/i.test(item.transaction_hash) ||
      !/^(?:[0-9]{1,100}|0x[0-9a-f]{64})$/i.test(item.token_id) ||
      !Number.isFinite(Date.parse(item.timestamp)) || Date.parse(item.timestamp) > Date.now()) return null;
  return {
    key: walletEngineTradeKey(item),
    wallet: item.proxy_wallet.toLowerCase(),
    conditionId: item.condition_id.toLowerCase(),
    tokenId: item.token_id,
    outcome: item.outcome,
    outcomeIndex: item.outcome_index,
    side: item.side,
    size,
    price,
    valueUsd: amount,
    at: item.timestamp,
    transactionHash: item.transaction_hash,
  };
}

/** A token for one outcome must never inherit another outcome's label. */
export function publicFillMatchesMarket(fill: TerminalPublicFill, market: TerminalMarketIdentity) {
  const index = fill.outcomeIndex;
  return fill.conditionId === market.conditionId && market.outcomes.length === 2 &&
    market.clobTokenIds[index] === fill.tokenId &&
    market.outcomes[index]?.trim().toLowerCase() === fill.outcome.trim().toLowerCase();
}

async function pullSnapshot(): Promise<TerminalLiveSourceSnapshot> {
  const started = Date.now();
  const { games, errors: discoveryErrors } =
    await loadActiveCs2Markets(7, started + 6_000);
  const conditionIds = selectRotatingWalletMarkets(games, started);
  const errors = discoveryErrors.map(() => "catalog_discovery_incomplete");
  if (!conditionIds.length) {
    return {
      status: "no_active_markets",
      checkedAt: new Date().toISOString(),
      conditionIds, markets: [], fills: [], errors,
      marketsChecked: 0, marketsIncomplete: 0,
      sampling: "five_markets_first_page_only",
    };
  }
  const [pages, marketResult] = await Promise.all([
    Promise.allSettled(conditionIds.map((id) => fetchTradesByCondition(id, {
      maxPages: 1,
      retryAttempts: 1,
      timeoutMs: 4_000,
      deadlineMs: started + SOURCE_TIMEOUT_MS,
    }))),
    fetchTerminalMarketIdentities(conditionIds).catch(() => [] as TerminalMarketIdentity[]),
  ]);
  const observed: TerminalPublicFill[] = [];
  const identities = new Map(marketResult.map(m => [m.conditionId, m]));
  if (marketResult.length !== conditionIds.length) errors.push("market_identity_incomplete");
  const keys = new Set<string>();
  let marketsChecked = 0, marketsIncomplete = 0;
  for (const response of pages) {
    if (response.status === "rejected") {
      errors.push("public_trade_source_failed");
      marketsIncomplete++;
      continue;
    }
    marketsChecked++;
    const page = response.value;
    if (page.hasMore || page.completion !== "complete" || page.invalidRows || page.errors?.length) {
      marketsIncomplete++;
    }
    for (const raw of page.items) {
      const fill = summarizePublicFill(raw);
      if (!fill || keys.has(fill.key)) continue;
      const market = identities.get(fill.conditionId);
      if (market && !publicFillMatchesMarket(fill, market)) {
        errors.push("public_fill_market_identity_mismatch");
        continue;
      }
      keys.add(fill.key);
      observed.push(fill);
    }
  }
  if (!marketsChecked) throw new Error("public_trade_source_unavailable");
  observed.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return {
    status: marketsIncomplete || errors.length ? "partial" : "observed",
    checkedAt: new Date().toISOString(),
    conditionIds,
    markets: marketResult,
    fills: observed.slice(0, MAX_VISIBLE),
    errors: [...new Set(errors)],
    marketsChecked,
    marketsIncomplete,
    sampling: "five_markets_first_page_only",
  };
}

export function readTerminalLivePublicSource() {
  const now = Date.now();
  if (cache && now - cache.at < CACHE_MS) return Promise.resolve(cache.data);
  if (!inflight) {
    inflight = pullSnapshot().then((data) => {
      cache = { at: Date.now(), data };
      return data;
    }).finally(() => { inflight = null; });
  }
  return inflight;
}
