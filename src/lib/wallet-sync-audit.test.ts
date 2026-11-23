import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";

// Regression tests use in-memory API/DB responses only; no provider or database I/O.
const stub = vi.hoisted(() => ({
  db: null as any,
  byCondition: vi.fn(),
  byWallet: vi.fn(),
  analytics: vi.fn(),
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: stub.db }));
vi.mock("@/lib/polymarket/wallet-engine", () => ({
  fetchTradesByCondition: stub.byCondition,
  fetchTradesByWallet: stub.byWallet,
}));
vi.mock("@/features/terminal/server/wallet-analytics-write.server", () => ({ saveWalletAnalytics: stub.analytics }));
import { runWalletSync } from "./wallet-sync.server";

const condition = `0x${"a".repeat(64)}`;
const address = `0x${"b".repeat(40)}`;
const trade = (n: number) => ({
  condition_id: condition,
  transaction_hash: `tx${n}`,
  proxy_wallet: address,
  timestamp: new Date(1_795_300_000_000 + n * 1000).toISOString(),
  side: "BUY",
  outcome: "A",
  outcome_index: 0,
  size: "1200",
  price: "0.5",
  token_id: "token",
});
let wallet: any;
let trades: any[];
let anomalies: any[];
let stats: any[];
let runs: any[];
let additionalWallets: any[];
let analyticsByWallet: Record<string, any[]>;

let failTradeInsert = false;
let concurrentBatch = false;
let failStartLog = false;
let failAnomalyInsert = false;
let rowCap = 1000;
function database() {
  return {
    from(table: string) {
      let op = "read",
        payload: any,
        select = "",
        one = false,
        limit = Infinity,
        options: any = {};
      const filters: Array<(row: any) => boolean> = [];
      const orders: Array<[string, boolean]> = [];
      const q: any = {
        upsert(value: any, opts: any) {
          op = "upsert";
          payload = value;
          options = opts;
          return q;
        },
        insert(value: any) {
          op = "insert";
          payload = value;
          return q;
        },
        update(value: any) {
          op = "update";
          payload = value;
          return q;
        },
        select(value = "*") {
          select = value;
          return q;
        },
        eq(key: string, value: any) {
          filters.push((row) => row[key] === value);
          return q;
        },
        in(key: string, values: any[]) {
          filters.push((row) => values.includes(row[key]));
          return q;
        },
        gt(key: string, value: any) {
          filters.push((row) => row[key] > value);
          return q;
        },
        lt(key: string, value: any) {
          filters.push((row) => row[key] < value);
          return q;
        },
        limit(value: number) {
          limit = value;
          return q;
        },
        order(key: string, opts?: { ascending?: boolean }) {
          orders.push([key, opts?.ascending !== false]);
          return q;
        },
        abortSignal() {
          return q;
        },
        single() {
          one = true;
          return q;
        },
        maybeSingle() {
          one = true;
          return q;
        },
        then(resolve: any, reject: any) {
          let result: any = { data: [], error: null };
          if (table === "wallet_addresses") {
            const addresses = [...(wallet ? [wallet] : []), ...additionalWallets];
            if (op === "upsert") {
              const existing = addresses.find((w) => w.address === payload.address);
              if (existing) {
                if (options.ignoreDuplicates) result.data = null;
                else if (payload.source !== existing.source)
                  result = {
                    data: null,
                    error: { message: "wallet_address_identity_immutable", code: "23514" },
                  };
                else {
                  Object.assign(existing, payload);
                  result.data = existing;
                }
              } else {
                const inserted = {
                  id: wallet ? `wallet-${additionalWallets.length + 2}` : "wallet-1",
                  ...payload,
                };
                if (!wallet) wallet = inserted;
                else additionalWallets.push(inserted);
                result.data = inserted;
              }
            } else {
              let selected = addresses.filter((row) => filters.every((fn) => fn(row)));
              for (const [key, ascending] of [...orders].reverse())
                selected.sort((a, b) =>
                  a[key] === b[key] ? 0 : (a[key] < b[key] ? -1 : 1) * (ascending ? 1 : -1),
                );
              selected = selected.slice(0, limit);
              if (op === "update") for (const row of selected) Object.assign(row, payload);
              result.data = one
                ? (selected[0] ?? null)
                : selected.map((row) =>
                    select.includes("wallet_analytics")
                      ? {
                          ...row,
                          wallet_analytics: analyticsByWallet[row.id] ?? [
                            { id: "analytics", calculated_for_market: null },
                          ],
                        }
                      : row,
                  );
            }
          } else if (table === "wallet_trades") {
            if (op === "insert") {
              if (concurrentBatch && Array.isArray(payload)) {
                trades.push(payload[0]);
                result.error = { message: "concurrent duplicate", code: "23505" };
              } else if (
                concurrentBatch &&
                trades.some((t) => t.transaction_hash === payload.transaction_hash)
              )
                result.error = { message: "concurrent duplicate", code: "23505" };
              else if (failTradeInsert) result.error = { message: "write failed", code: "XX001" };
              else trades.push(...(Array.isArray(payload) ? payload : [payload]));
            } else {
              const input = select === "id,wallet_id,side,size,price,value_usd" ? stats : trades;
              result.data = input
                .filter((row) => filters.every((fn) => fn(row)))
                .slice(0, Math.min(limit, rowCap));
            }
          } else if (table === "trade_anomalies" && op === "upsert") {
            if (failAnomalyInsert) result.error = { message: "temporary anomaly insert failure" };
            else {
              if (!options.ignoreDuplicates || options.onConflict !== "id")
                throw new Error("anomaly writes must ignore the evidence PK conflict");
              const inserted = payload.filter(
                (row: any) => !anomalies.some((stored) => stored.id === row.id),
              );
              anomalies.push(...inserted);
              result.data = inserted.map((row: any) => ({ id: row.id }));
            }
          } else if (table === "wallet_sync_runs") {
            if (op === "insert") {
              if (failStartLog) result.error = { message: "log unavailable" };
              else {
                const run = { id: `run-${runs.length}`, ...payload };
                runs.push(run);
                result.data = one ? run : [run];
              }
            } else if (op === "update") {
              for (const run of runs)
                if (filters.every((fn) => fn(run))) Object.assign(run, payload);
            }
          }
          return Promise.resolve(result).then(resolve, reject);
        },
      };
      return q;
    },
  };
}

beforeEach(() => {
  vi.restoreAllMocks();
  wallet = {
    id: "wallet-1",
    address,
    source: "discovered",
    is_watched: true,
    first_observed_at: "2026-01-01T00:00:00.000Z",
    last_activity_at: "2026-01-01T00:00:00.000Z",
  };
  trades = [];
  anomalies = [];
  stats = [];
  runs = [];
  additionalWallets = [];
  analyticsByWallet = {};
  failTradeInsert = false;
  concurrentBatch = false;
  failStartLog = false;
  failAnomalyInsert = false;
  rowCap = 1000;
  stub.db = database();
  stub.byCondition.mockReset().mockResolvedValue({ items: [trade(0), trade(1)], hasMore: false });
  stub.byWallet.mockReset().mockResolvedValue({ items: [trade(0), trade(1)], hasMore: false });
  stub.analytics.mockReset().mockResolvedValue({ error: null });
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      json: async () => [
        {
          id: "event",
          slug: "a-b",
          markets: [
            {
              conditionId: condition,
              active: true,
              closed: false,
              outcomes: '["A","B"]',
              volume: 100,
              gameStartTime: new Date(Date.now() + 60_000).toISOString(),
            },
          ],
        },
      ],
    })),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("wallet sync audit regressions", () => {
  it("preserves a watched discovered wallet and does not count it as new", async () => {
    wallet.metadata = { source_id: "original-discovery", keep: true };
    const result = await runWalletSync();
    expect(wallet.is_watched).toBe(true);
    expect(result.newWallets).toBe(0);
    expect(result.walletsProcessed).toBe(1);
    expect(wallet.metadata).toEqual({ source_id: "original-discovery", keep: true });
  });
  it("keeps an existing manual wallet source and still collects its trades", async () => {
    wallet.source = "manual";
    const result = await runWalletSync();
    expect(result.errors).toEqual([]);
    expect(wallet.source).toBe("manual");
    expect(wallet.is_watched).toBe(true);
    expect(stub.byWallet).toHaveBeenCalledOnce();
  });
  it("counts a wallet as new only once", async () => {
    wallet = null;
    expect((await runWalletSync()).newWallets).toBe(1);
    expect((await runWalletSync()).newWallets).toBe(0);
  });
  it("reports discovery failures and closes the already-started audit record", async () => {
    wallet.is_watched = false;
    stub.byCondition.mockRejectedValue(new Error("provider unavailable"));
    const result = await runWalletSync();
    expect(result.status).toBe("error");
    expect(result.errors.join(" ")).toContain("provider unavailable");
    expect(result.walletsProcessed).toBe(0);
    expect(runs[0].run_completed_at).toBeDefined();
    expect(runs[0].metadata.status).toBe("error");
    expect(runs[0].error_count).toBeGreaterThan(0);
  });
  it("does not report success when discovery consumes the wallet deadline", async () => {
    const realNow = Date.now();
    stub.byCondition.mockImplementation(async () => {
      vi.spyOn(Date, "now").mockReturnValue(realNow + 20_000);
      return { items: [trade(0)], hasMore: false };
    });
    const result = await runWalletSync();
    expect(result.status).toBe("error");
    expect(result.errors.join(" ")).toContain("Orçamento esgotado");
    expect(result.walletsProcessed).toBe(0);
    expect(runs[0].metadata.stoppedByDeadline).toBe(true);
    expect(stub.analytics).not.toHaveBeenCalled();
  });
  it("computes complete analytics over 1001 rows despite a server cap of 100", async () => {
    rowCap = 100;
    stats = Array.from({ length: 1001 }, (_, n) => ({
      id: String(n).padStart(6, "0"),
      wallet_id: wallet.id,
      side: "BUY",
      size: 100,
      price: 0.5,
      value_usd: 50,
    }));
    await runWalletSync();
    expect(stub.analytics.mock.calls[0]![1]).toMatchObject({
      total_trades: 1001,
      total_buy_volume: 50_050,
      calculated_for_market: null,
    });
    expect(stub.analytics.mock.calls[0]![1]).not.toHaveProperty("realized_pnl");
    expect(stub.analytics.mock.calls[0]![1]).not.toHaveProperty("win_rate");
  });
  it("preserves zero price and recorded zero notional in analytics", async () => {
    stats = [{ id: "a", wallet_id: wallet.id, side: "BUY", size: 100, price: 0, value_usd: 0 }];
    await runWalletSync();
    expect(stub.analytics.mock.calls[0]![1]).toMatchObject({
      total_trades: 1,
      total_buy_volume: 0,
    });
  });
  it("refuses oversized aggregates without saving partial analytics", async () => {
    stats = Array.from({ length: 20_001 }, (_, n) => ({
      id: String(n).padStart(6, "0"),
      wallet_id: wallet.id,
      side: "BUY",
      size: 100,
      price: 0.5,
      value_usd: 50,
    }));
    const result = await runWalletSync();
    expect(stub.analytics).not.toHaveBeenCalled();
    expect(result.status).toBe("partial");
    expect(result.errors.join(" ")).toContain("nenhum total parcial");
  });
  it("does not insert another anomaly when a sync adds no new trades", async () => {
    const first = await runWalletSync();
    const second = await runWalletSync();
    expect(first.tradesPersisted).toBe(2);
    expect(second.tradesPersisted).toBe(0);
    expect(second.tradesSkipped).toBe(2);
    expect(second.anomaliesDetected).toBe(0);
    expect(anomalies).toHaveLength(1);
    expect(anomalies[0].details).toMatchObject({
      scoreVersion: "wallet-movement-v2",
      movementKind: "accumulated-entry",
      movementUsd: 1_200,
      tradeCount: 2,
      firstTradeAt: trade(0).timestamp,
      lastTradeAt: trade(1).timestamp,
    });
  });
  it("recovers a failed anomaly insertion from confirmed trades on the next provider replay", async () => {
    failAnomalyInsert = true;
    const first = await runWalletSync();
    expect(first.tradesPersisted).toBe(2);
    expect(first.errors.join(" ")).toContain("temporary anomaly insert failure");
    expect(anomalies).toHaveLength(0);
    failAnomalyInsert = false;
    const second = await runWalletSync();
    expect(second.tradesPersisted).toBe(0);
    expect(second.anomaliesDetected).toBe(1);
    expect(anomalies).toHaveLength(1);
    expect((await runWalletSync()).anomaliesDetected).toBe(0);
  });
  it("keeps anomaly identity stable when provider evidence arrives in another order", async () => {
    await runWalletSync();
    const id = anomalies[0].id;
    stub.byWallet.mockResolvedValue({ items: [trade(1), trade(0)], hasMore: false });
    expect((await runWalletSync()).anomaliesDetected).toBe(0);
    expect(anomalies).toHaveLength(1);
    expect(anomalies[0].id).toBe(id);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
  it("keeps the accumulated entry and records a later burst from three distinct transactions", async () => {
    stub.byWallet.mockResolvedValue({ items: [trade(0)], hasMore: false });
    await runWalletSync();
    expect(anomalies).toHaveLength(0);
    stub.byWallet.mockResolvedValue({ items: [trade(0), trade(1)], hasMore: false });
    expect((await runWalletSync()).anomaliesDetected).toBe(1);
    stub.byWallet.mockResolvedValue({ items: [trade(0), trade(1), trade(2)], hasMore: false });
    expect((await runWalletSync()).anomaliesDetected).toBe(1);
    expect(new Set(anomalies.map((row) => row.id)).size).toBe(2);
    expect(anomalies[1].details).toMatchObject({
      tradeCount: 3,
      movementKind: "burst",
      evidenceScope: "current_provider_window",
      overlappingWindowsPossible: true,
    });
  });
  it.each(["BUY", "SELL"])(
    "records an individual US$ 1,000 %s from a confirmed fill",
    async (side) => {
      stub.byWallet.mockResolvedValue({
        items: [
          {
            ...trade(0),
            side,
            size: "2000",
            transaction_hash: `0x${"c".repeat(64)}`,
            token_id: "9".repeat(77),
          },
        ],
        hasMore: true,
      });
      const result = await runWalletSync();
      expect(result.tradesPersisted).toBe(1);
      expect(result.anomaliesDetected).toBe(1);
      expect(anomalies[0]).toMatchObject({
        anomaly_type: "large_trade",
        score: 50,
        details: {
          movementKind: side === "BUY" ? "large-buy" : "large-sell",
          tradeCount: 1,
          transactionCount: 1,
          totalVolume: 1_000,
          providerPageTruncated: true,
        },
      });
    },
  );
  it("preserves two small adjacent buys in the ledger without creating an alert", async () => {
    stub.byWallet.mockResolvedValue({
      items: [trade(0), trade(1)].map((row) => ({ ...row, size: "20" })),
      hasMore: false,
    });
    const result = await runWalletSync();
    expect(result.tradesPersisted).toBe(2);
    expect(result.anomaliesDetected).toBe(0);
  });
  it("keeps distinct fills in one transaction and does not classify them as a burst", async () => {
    stub.byWallet.mockResolvedValue({
      items: [0, 1, 2].map((n) => ({ ...trade(0), transaction_hash: "one-tx", log_index: n })),
      hasMore: false,
    });
    const result = await runWalletSync();
    expect(result.tradesPersisted).toBe(3);
    expect(anomalies.map((row) => row.details.movementKind)).toEqual(["accumulated-entry"]);
    expect(anomalies[0].details.transactionCount).toBe(1);
  });
  it("does not create anomaly evidence when trade persistence failed", async () => {
    failTradeInsert = true;
    const result = await runWalletSync();
    expect(result.tradesCollected).toBe(2);
    expect(result.tradesPersisted).toBe(0);
    expect(result.errors.join(" ")).toContain("write failed");
    expect(anomalies).toHaveLength(0);
  });
  it("does not treat one repeated input trade as two anomaly observations", async () => {
    stub.byWallet.mockResolvedValue({ items: [trade(0), trade(0)], hasMore: false });
    const result = await runWalletSync();
    expect(result.tradesPersisted).toBe(1);
    expect(result.tradesSkipped).toBe(1);
    expect(anomalies).toHaveLength(0);
  });
  it("makes provider page limits and incompleteness explicit", async () => {
    stub.byCondition.mockResolvedValue({ items: [trade(0)], hasMore: true, nextCursor: "pending" });
    const result = await runWalletSync();
    expect(stub.byCondition.mock.calls[0]![1]).toMatchObject({ maxPages: 1, retryAttempts: 1 });
    expect(result.status).toBe("partial");
    expect(result.marketsProcessed).toBe(1);
    expect(result.errors.join(" ")).toContain("há dados pendentes");
  });
  it("reports the discovery market limit rather than claiming a complete six-market run", async () => {
    const markets = Array.from({ length: 6 }, (_, n) => ({
      conditionId: `0x${String(n + 1).repeat(64)}`,
      active: true,
      closed: false,
      outcomes: '["A","B"]',
      volume: 100,
      gameStartTime: new Date(Date.now() + 60_000).toISOString(),
    }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => [{ id: "event", slug: "six", markets }] })),
    );
    const result = await runWalletSync();
    expect(result.status).toBe("partial");
    expect(stub.byCondition).toHaveBeenCalledTimes(5);
    expect(result.errors.join(" ")).toContain("há mercados pendentes");
  });
  it("collects a manually watched wallet absent from market discovery", async () => {
    wallet.source = "manual";
    stub.byCondition.mockResolvedValue({ items: [], hasMore: false });
    const result = await runWalletSync();
    expect(stub.byWallet).toHaveBeenCalledWith(address, expect.any(Object));
    expect(result.tradesPersisted).toBe(2);
    expect(wallet).toMatchObject({ source: "manual", is_watched: true });
  });
  it("makes an oversized watchlist explicit and never exceeds the wallet limit", async () => {
    additionalWallets = Array.from({ length: 20 }, (_, n) => ({
      id: `watched-${n}`,
      address: `0x${(n + 1).toString(16).padStart(40, "0")}`,
      source: "manual",
      is_watched: true,
      last_activity_at: "2026-01-01T00:00:00.000Z",
    }));
    stub.byCondition.mockResolvedValue({ items: [], hasMore: false });
    stub.byWallet.mockResolvedValue({ items: [], hasMore: false });
    const result = await runWalletSync();
    expect(result.status).toBe("partial");
    expect(stub.byWallet).toHaveBeenCalledTimes(20);
    expect(result.errors.join(" ")).toContain("carteiras acompanhadas; há carteiras pendentes");
  });
  it("recovers missing global analytics even when market-scoped analytics already exists", async () => {
    wallet.is_watched = false;
    analyticsByWallet[wallet.id] = [{ id: "market", calculated_for_market: condition }];
    stub.byCondition.mockResolvedValue({ items: [], hasMore: false });
    await runWalletSync();
    expect(stub.analytics).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ wallet_id: wallet.id, calculated_for_market: null }),
      expect.anything(),
    );
  });
  it("initializes a new discovered wallet from the real minimum and maximum trade times", async () => {
    wallet = null;
    stub.byCondition.mockResolvedValue({ items: [trade(1), trade(0)], hasMore: false });
    await runWalletSync();
    expect(wallet.first_observed_at).toBe(trade(0).timestamp);
    expect(wallet.last_activity_at).toBe(trade(1).timestamp);
    expect(wallet.metadata).toMatchObject({
      source_id: "polymarket-data-api-v2",
      source_url: `https://data-api.polymarket.com/v2/trades?condition=${condition}`,
    });
  });
  it("advances activity from ledger evidence without changing the first observation or moving backwards", async () => {
    const firstObserved = wallet.first_observed_at;
    await runWalletSync();
    expect(wallet.last_activity_at).toBe(trade(1).timestamp);
    stub.byWallet.mockResolvedValue({ items: [trade(0)], hasMore: false });
    await runWalletSync();
    expect(wallet.last_activity_at).toBe(trade(1).timestamp);
    expect(wallet.first_observed_at).toBe(firstObserved);
  });
  it("counts only rows actually won in a concurrent insert fallback", async () => {
    concurrentBatch = true;
    const result = await runWalletSync();
    expect(result.tradesPersisted).toBe(1);
    expect(result.tradesSkipped).toBe(1);
    // The other writer's row is confirmed by a ledger re-read, so both rows are real evidence.
    expect(anomalies).toHaveLength(1);
  });
  it("refuses provider work if its start cannot be audited", async () => {
    failStartLog = true;
    const result = await runWalletSync();
    expect(result.status).toBe("error");
    expect(result.errors.join(" ")).toContain("log unavailable");
    expect(fetch).not.toHaveBeenCalled();
    expect(stub.byCondition).not.toHaveBeenCalled();
  });
  it("bounds a hung Gamma fetch and preserves the failed run record", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => {})),
    );
    const work = runWalletSync();
    await vi.advanceTimersByTimeAsync(20_000);
    const result = await work;
    expect(result.status).toBe("error");
    expect(result.errors.join(" ")).toContain("Orçamento da sincronização esgotado");
    expect(runs[0].run_completed_at).toBeDefined();
    expect(stub.byCondition).not.toHaveBeenCalled();
  });
});
