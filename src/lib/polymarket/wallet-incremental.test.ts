import { describe, expect, it, vi } from "vitest";
import {
  WalletIncrementalController,
  validateWalletIncrementalCheckpoint,
  type WalletIncrementalCheckpoint,
  type WalletIncrementalConfig,
  type WalletIncrementalRow,
} from "./wallet-incremental";
import {
  WalletProviderDeferredError,
  type EngineTrade,
  type PaginatedResult,
} from "./wallet-engine";

const condition = `0x${"a".repeat(64)}`;
const conditionB = `0x${"b".repeat(64)}`;
const conditionC = `0x${"c".repeat(64)}`;
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
function trade(n: number, conditionId = condition): EngineTrade {
  return {
    id: `fixture-${n}`,
    proxy_wallet: `0x${"d".repeat(40)}`,
    condition_id: conditionId,
    token_id: "123",
    side: n % 2 ? "SELL" : "BUY",
    size: "10",
    price: "0.5",
    timestamp: new Date(1_790_000_000_000 + n * 1000).toISOString(),
    outcome: "A",
    outcome_index: 0,
    transaction_hash: `0x${n.toString(16).padStart(64, "0")}`,
    source_id: "test-only-provider",
    source_url: "https://example.test/trades",
    fetched_at: "2026-11-22T00:00:00Z",
    receivedAt: "2026-11-22T00:00:00Z",
    observedLatencyMs: 0,
  };
}
const page = (
  items: EngineTrade[] = [],
  nextCursor: string | null = null,
): PaginatedResult<EngineTrade> => ({
  items,
  nextCursor,
  hasMore: nextCursor != null,
  totalFetched: items.length,
  completion: nextCursor ? "page_limit" : "complete",
});
function harness(config: WalletIncrementalConfig = {}, conditionIds = [condition]) {
  let state: unknown = null,
    now = 1_800_000_000_000;
  const ledger = new Map<string, EngineTrade>();
  const store = {
    load: vi.fn(async () => (state == null ? null : copy(state))),
    compareAndSwap: vi.fn(async (expected: number | null, next: WalletIncrementalCheckpoint) => {
      const revision = state == null ? null : (state as WalletIncrementalCheckpoint).revision;
      if (revision !== expected) return false;
      state = copy(next);
      return true;
    }),
  };
  const sink = {
    append: vi.fn(async (rows: readonly WalletIncrementalRow[]) => {
      for (const row of rows) {
        const existing = ledger.get(row.key);
        if (existing && JSON.stringify(existing) !== JSON.stringify(row.trade))
          throw new Error("same-key payload changed");
        ledger.set(row.key, copy(row.trade));
      }
      return { acknowledgedKeys: rows.map((row) => row.key) };
    }),
  };
  const fetchPage = vi.fn(
    async (_request: {
      conditionId: string;
      cursor: string | null;
      signal: AbortSignal;
      deadlineMs: number;
    }) => page(),
  );
  const options = {
    scopeId: "isolated-test",
    conditionIds,
    store,
    sink,
    fetchPage,
    now: () => now,
    config: { maxRequestsPerRound: 1, maxConcurrent: 1, newestFirst: true, ...config },
  };
  return {
    store,
    sink,
    fetchPage,
    ledger,
    create: () => new WalletIncrementalController(options),
    get state() {
      return state as WalletIncrementalCheckpoint;
    },
    set state(value: WalletIncrementalCheckpoint) {
      state = copy(value);
    },
    advance(ms = 5_000) {
      now += ms;
    },
  };
}

describe("isolated wallet incremental collection", () => {
  it("starts no I/O or timer when constructed", () => {
    const h = harness();
    h.create();
    expect(h.store.load).not.toHaveBeenCalled();
    expect(h.fetchPage).not.toHaveBeenCalled();
    expect(h.sink.append).not.toHaveBeenCalled();
  });
  it("separates head polling from historical work and returns to a fresh head after exhaustion", async () => {
    const h = harness();
    h.fetchPage.mockResolvedValueOnce(page([trade(2), trade(1)], "older"));
    await h.create().runRound();
    expect(h.state.markets[condition]!.history[0]!.cursor).toBe("older");
    h.advance();
    h.fetchPage.mockResolvedValueOnce(page([trade(0)]));
    await h.create().runRound();
    expect(h.state.markets[condition]!.sourceHistoryExhausted).toBe(true);
    h.advance();
    h.fetchPage.mockResolvedValueOnce(page([trade(3), trade(2), trade(1), trade(0)]));
    await h.create().runRound();
    expect(h.fetchPage.mock.calls.map(([request]) => request.cursor)).toEqual([
      null,
      "older",
      null,
    ]);
    expect(h.ledger.size).toBe(4);
  });
  it("prioritizes a fresh head across markets without dropping historical work", async () => {
    const h = harness({ maxRequestsPerRound: 2, maxConcurrent: 1 },
      [condition, conditionB]);
    h.fetchPage.mockResolvedValueOnce(page([trade(1, condition)], "older-A"));
    h.fetchPage.mockResolvedValueOnce(page([trade(2, conditionB)], "older-B"));
    await h.create().runRound();
    h.advance();
    const checkpoint = h.state;
    checkpoint.nextMarketIndex = 0;
    checkpoint.markets[condition]!.preferHistory = true;
    checkpoint.markets[conditionB]!.preferHistory = true;
    h.state = checkpoint;
    h.fetchPage.mockClear();
    h.fetchPage.mockResolvedValueOnce(page([trade(3, condition)]));
    h.fetchPage.mockResolvedValueOnce(page([trade(4, conditionB)]));
    const next = await h.create().runRound();
    expect(h.fetchPage.mock.calls.map(([req]) => [req.conditionId, req.cursor]))
      .toEqual([[condition, null], [conditionB, "older-B"]]);
    expect(next.headRequests).toBe(1);
    expect(next.historyRequests).toBe(1);
    expect(h.ledger.size).toBe(4);
  });
  it("stores a pending page before append and preserves work after append failure", async () => {
    const h = harness();
    h.fetchPage.mockResolvedValueOnce(page([trade(1)], "older"));
    h.sink.append.mockRejectedValueOnce(new Error("sink offline"));
    const failed = await h.create().runRound();
    expect(failed.status).toBe("partial");
    expect(h.state.markets[condition]!.pending?.rows).toHaveLength(1);
    expect(h.state.markets[condition]!.history).toEqual([]);
    expect(h.state.markets[condition]!.headKeys).toEqual([]);
    h.advance();
    const resumed = await h.create().runRound();
    expect(resumed.acknowledgedTrades).toBe(1);
    expect(h.ledger.size).toBe(1);
    expect(h.state.markets[condition]!.pending).toBeNull();
    expect(h.fetchPage.mock.calls[1]?.[0].cursor).toBe("older");
  });
  it("recovers a crash after durable append but before committing the cursor without double insertion", async () => {
    const h = harness();
    h.fetchPage.mockResolvedValueOnce(page([trade(1)], "older"));
    const originalCAS = h.store.compareAndSwap.getMockImplementation()!;
    let crashed = false;
    h.store.compareAndSwap.mockImplementation(async (revision, next) => {
      if (!crashed && h.ledger.size && next.markets[condition]!.pending === null) {
        crashed = true;
        throw new Error("simulated crash after append");
      }
      return originalCAS(revision, next);
    });
    await h.create().runRound();
    expect(h.ledger.size).toBe(1);
    expect(h.state.markets[condition]!.pending).not.toBeNull();
    h.advance();
    await h.create().runRound();
    expect(h.ledger.size).toBe(1);
    expect(h.sink.append).toHaveBeenCalledTimes(2);
    expect(h.state.markets[condition]!.pending).toBeNull();
  });
  it("requires every exact key to be acknowledged and retries partial acknowledgements", async () => {
    const h = harness();
    h.fetchPage.mockResolvedValueOnce(page([trade(1), trade(2)], "older"));
    h.sink.append.mockResolvedValueOnce({ acknowledgedKeys: [] });
    await h.create().runRound();
    expect(h.state.markets[condition]!.pending?.rows).toHaveLength(2);
    expect(h.state.markets[condition]!.history).toEqual([]);
    h.advance();
    await h.create().runRound();
    expect(h.ledger.size).toBe(2);
  });
  it("does not append or move a cursor when checkpoint CAS rejects the pending record", async () => {
    const h = harness();
    h.fetchPage.mockResolvedValueOnce(page([trade(1)], "older"));
    const originalCAS = h.store.compareAndSwap.getMockImplementation()!;
    h.store.compareAndSwap.mockImplementation(async (revision, next) =>
      next.markets[condition]!.pending ? false : originalCAS(revision, next),
    );
    const result = await h.create().runRound();
    expect(result.status).toBe("conflict");
    expect(h.sink.append).not.toHaveBeenCalled();
    expect(h.state.markets[condition]!.history).toEqual([]);
  });
  it("rejects another condition's trade before append and leaves an explicit gap", async () => {
    const h = harness();
    h.fetchPage.mockResolvedValueOnce(page([trade(1, conditionB)], "older"));
    await h.create().runRound();
    expect(h.sink.append).not.toHaveBeenCalled();
    expect(h.state.markets[condition]!.headKeys).toEqual([]);
    expect(h.state.markets[condition]!.gaps).toContain("page_validation_failed");
  });
  it("acknowledges valid rows but does not advance when the provider skipped invalid rows", async () => {
    const h = harness();
    h.fetchPage.mockResolvedValueOnce({ ...page([trade(1)], "older"), invalidRows: 1 });
    await h.create().runRound();
    expect(h.ledger.size).toBe(1);
    expect(h.state.markets[condition]!.headKeys).toEqual([]);
    expect(h.state.markets[condition]!.history).toEqual([]);
    expect(h.state.markets[condition]!.gaps).toContain("invalid_source_rows");
  });
  it("does not interpret missing continuation or repeated cursors as complete coverage", async () => {
    const h = harness();
    h.fetchPage.mockResolvedValueOnce({
      ...page([trade(1)]),
      hasMore: true,
      completion: "unknown",
    });
    await h.create().runRound();
    expect(h.state.markets[condition]!.gaps).toContain("unknown");
    expect(h.state.markets[condition]!.sourceHistoryExhausted).toBe(false);
    h.advance();
    h.fetchPage.mockResolvedValueOnce(page([trade(2)], "older"));
    await h.create().runRound();
    h.advance();
    h.fetchPage.mockResolvedValueOnce(page([trade(0)], "older"));
    await h.create().runRound();
    expect(h.state.markets[condition]!.history[0]!.cursor).toBe("older");
    expect(h.state.markets[condition]!.gaps).toContain("cursor_loop_or_limit");
  });
  it("rotates markets fairly even with a one-request budget and existing backfill", async () => {
    const h = harness({}, [condition, conditionB, conditionC]);
    h.fetchPage.mockImplementation(async (request) =>
      page([trade(1, request.conditionId)], "older"),
    );
    await h.create().runRound();
    await h.create().runRound();
    await h.create().runRound();
    expect(h.fetchPage.mock.calls.map(([request]) => request.conditionId)).toEqual([
      condition,
      conditionB,
      conditionC,
    ]);
  });
  it("reserves the request budget durably across process/controller restarts", async () => {
    const h = harness({ maxRequestsPerMinute: 1 });
    h.fetchPage.mockResolvedValueOnce(page([trade(1)], "older"));
    await h.create().runRound();
    h.advance();
    const limited = await h.create().runRound();
    expect(limited.status).toBe("deferred");
    expect(h.fetchPage).toHaveBeenCalledTimes(1);
    expect(h.state.requestsInWindow).toBe(1);
    h.advance(60_000);
    await h.create().runRound();
    expect(h.fetchPage).toHaveBeenCalledTimes(2);
  });
  it("honors provider Retry-After globally without shortening a long delay", async () => {
    const h = harness({}, [condition, conditionB]);
    h.fetchPage.mockRejectedValueOnce(
      new WalletProviderDeferredError("rate limit", 1_800_000_120_000),
    );
    await h.create().runRound();
    h.advance(60_000);
    const held = await h.create().runRound();
    expect(held.status).toBe("deferred");
    expect(h.fetchPage).toHaveBeenCalledTimes(1);
    expect(held.nextPollAt).toBeGreaterThanOrEqual(1_800_000_120_000);
  });
  it("limits real concurrent in-flight requests and round request count", async () => {
    const h = harness({ maxConcurrent: 2, maxRequestsPerRound: 3 }, [
      condition,
      conditionB,
      conditionC,
    ]);
    let active = 0,
      highest = 0;
    h.fetchPage.mockImplementation(async () => {
      active++;
      highest = Math.max(highest, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active--;
      return page();
    });
    const result = await h.create().runRound();
    expect(result.requests).toBe(3);
    expect(highest).toBe(2);
  });
  it("bounds a hung provider and never appends or advances after round cancellation", async () => {
    const h = harness({ maxRoundMs: 15 });
    h.fetchPage.mockImplementation(() => new Promise(() => {}));
    const result = await h.create().runRound();
    expect(result.status).toBe("deferred");
    expect(h.fetchPage.mock.calls[0]![0].signal.aborted).toBe(true);
    expect(h.sink.append).not.toHaveBeenCalled();
    expect(h.state.markets[condition]!.headKeys).toEqual([]);
  });
  it("never overlaps two rounds on the same controller", async () => {
    const h = harness({ maxRoundMs: 15 });
    h.fetchPage.mockImplementation(() => new Promise(() => {}));
    const controller = h.create();
    const first = controller.runRound();
    expect((await controller.runRound()).issues).toContain("round_already_running");
    await first;
    expect(h.fetchPage).toHaveBeenCalledTimes(1);
  });
  it("requires explicit newest-first verification before using an overlap as a stopping boundary", async () => {
    const h = harness({ newestFirst: false });
    h.fetchPage.mockResolvedValueOnce(page([trade(1)], "older"));
    await h.create().runRound();
    h.advance();
    h.fetchPage.mockResolvedValueOnce(page([trade(0)]));
    await h.create().runRound();
    h.advance();
    h.fetchPage.mockResolvedValueOnce(page([trade(2), trade(1)], "gap"));
    await h.create().runRound();
    expect(h.state.markets[condition]!.history[0]!.stopKeys).toEqual([]);
  });
  it("resets to an explicit full source walk if the bounded segment queue overflows", async () => {
    const h = harness({ maxBackfillJobs: 1 });
    h.fetchPage.mockResolvedValueOnce(page([trade(1)], "older"));
    await h.create().runRound();
    h.advance();
    const state = h.state;
    state.markets[condition]!.preferHistory = false;
    h.state = state;
    h.fetchPage.mockResolvedValueOnce(page([trade(3)], "gap"));
    await h.create().runRound();
    expect(h.state.markets[condition]!.history).toHaveLength(1);
    expect(h.state.markets[condition]!.history[0]).toMatchObject({ cursor: "gap", stopKeys: [] });
    expect(h.state.markets[condition]!.gaps).toContain("backfill_queue_limit");
  });
  it("rejects a corrupt or cross-scope checkpoint before any fetch/append", async () => {
    const h = harness();
    await h.create().runRound();
    const wrong = h.state;
    wrong.scopeId = "another-scope";
    h.state = wrong;
    h.fetchPage.mockClear();
    h.sink.append.mockClear();
    expect((await h.create().runRound()).status).toBe("error");
    expect(h.fetchPage).not.toHaveBeenCalled();
    expect(h.sink.append).not.toHaveBeenCalled();
    expect(() => validateWalletIncrementalCheckpoint({ version: 2 }, "isolated-test")).toThrow();
  });
  it("continues long historical walks past the bounded cursor-memory window with an explicit limitation", async () => {
    const h = harness({ maxCursorsPerJob: 1 });
    h.fetchPage.mockResolvedValueOnce(page([trade(3)], "a"));
    await h.create().runRound();
    h.fetchPage.mockResolvedValueOnce(page([trade(2)], "b"));
    await h.create().runRound();
    h.fetchPage.mockResolvedValueOnce(page([trade(1)], "c"));
    await h.create().runRound();
    expect(h.state.markets[condition]!.history[0]).toMatchObject({ cursor: "c", visited: ["b"] });
    expect(h.state.markets[condition]!.gaps).toContain("cursor_tracking_limit");
    h.fetchPage.mockResolvedValueOnce(page([trade(0)]));
    await h.create().runRound();
    expect(h.state.markets[condition]!.history).toEqual([]);
    expect(h.ledger.size).toBe(4);
  });
  it("targets 5 seconds after a completed head and treats the checkpoint as observations only", async () => {
    const h = harness();
    const result = await h.create().runRound();
    expect(result.nextPollAt).toBe(1_800_000_005_000);
    expect(result.checkpoint?.markets[condition]!.sourceHistoryExhausted).toBe(true);
    expect(result.checkpoint).not.toHaveProperty("financialCoverage");
  });
});

describe("checkpoint pruning (7x NEXT, 2026-11-23)", () => {
  it("drops markets that left the selection and hold no pending page, so the checkpoint stops growing", async () => {
    const h = harness();
    await h.create().runRound();
    const other = "0x" + "e".repeat(64);
    const pendingId = "0x" + "d".repeat(64);
    const s = h.state;
    s.markets[other] = { ...s.markets[condition]!, pending: null };
    s.markets[pendingId] = { ...s.markets[condition]!, pending: s.markets[condition]!.pending ?? null };
    h.state = s;
    h.advance(60_000);
    await h.create().runRound();
    expect(Object.keys(h.state.markets)).toContain(condition);
    expect(Object.keys(h.state.markets)).not.toContain(other);
  });
});
