import { describe, expect, it, vi } from "vitest";
import { assertTerminalAdmin, addTerminalWallet } from "./pro-terminal-admin.server";
import { validateTerminalWallet } from "./pro-terminal-contracts";
const address = "0x" + "a".repeat(40);
function db(existing: unknown = null, error: unknown = null) {
  const writes: any[] = [];
  const q: any = {
    select: () => q,
    eq: () => q,
    maybeSingle: async () => ({ data: existing, error }),
    update: (row: any) => {
      writes.push({ update: row });
      return q;
    },
    insert: (row: any) => {
      writes.push({ insert: row });
      return q;
    },
    then: (resolve: any) => resolve({ error }),
  };
  return { db: { from: vi.fn(() => q) }, writes };
}
describe("Terminal global watchlist authorization and preservation", () => {
  it.each([
    { data: false, error: null },
    { data: true, error: { message: "offline" } },
    { data: null, error: null },
  ])("fails closed on unauthorized or failed role reads", async (response) => {
    await expect(
      assertTerminalAdmin({ userId: "u", supabase: { rpc: async () => response } }),
    ).rejects.toThrow("administradores");
  });
  it("checks the authenticated identity, not an identity supplied by the browser", async () => {
    const rpc = vi.fn(async () => ({ data: true, error: null }));
    await assertTerminalAdmin({ userId: "session-id", supabase: { rpc } });
    expect(rpc).toHaveBeenCalledWith("has_role", { _user_id: "session-id", _role: "admin" });
  });
  it("canonicalizes real addresses and bounds aliases", () => {
    expect(
      validateTerminalWallet({ address: "  " + address.toUpperCase() + " ", alias: " Alfa " }),
    ).toEqual({ address, alias: "Alfa" });
    for (const invalid of ["", "0x123", "0x" + "z".repeat(40), address + "extra"])
      expect(() => validateTerminalWallet({ address: invalid })).toThrow();
    expect(() => validateTerminalWallet({ address, alias: "x".repeat(81) })).toThrow();
  });
  it("preserves provenance, identity and metadata of a discovered wallet", async () => {
    const fake = db({
      id: "w",
      address,
      source: "discovered",
      metadata: { keep: true },
      is_watched: false,
    });
    await addTerminalWallet(fake.db, { address, alias: null });
    expect(fake.writes).toEqual([{ update: { is_watched: true } }]);
  });
  it("inserts only a validated manual watchlist identity without touching history", async () => {
    const fake = db();
    await addTerminalWallet(fake.db, { address, alias: "Alfa" });
    expect(fake.writes).toEqual([
      { insert: { address, alias: "Alfa", source: "manual", is_watched: true } },
    ]);
    expect(fake.db.from.mock.calls.flat()).not.toContain("wallet_trades");
  });
  it("does not turn a read/write error into a successful addition", async () => {
    const fake = db(null, { message: "permission denied" });
    await expect(addTerminalWallet(fake.db, { address, alias: null })).rejects.toThrow("consultar");
    expect(fake.writes).toEqual([]);
  });
});

describe("operational status matches the actual 0180 schema", () => {
  it("reports provider throttling and backlog without leaking raw conditions or issues", async () => {
    const { readTerminalSyncStatus } = await import("./pro-terminal-admin.server");
    const q = { select: () => q, order: () => q, limit: async () => ({ error: null, data: [{
      run_started_at: "2026-11-22T17:00:00Z", run_completed_at: "2026-11-22T17:00:01Z", error_count: 1,
      metadata: { status: "deferred", issues: ["private-condition:HTTP 429; provider retry deferred"], pendingPages: 0, historyJobs: 22, requestCount: 1 },
    }] }) };
    const result = await readTerminalSyncStatus({ from: () => q } as any);
    expect(result?.diagnostics).toMatchObject({ recentThrottledRuns: 1, pendingPages: 0, historyJobs: 22, requestCount: 1 });
    expect(JSON.stringify(result)).not.toContain("private-condition");
  });
  it.each([
    [null, null],
    [
      {
        run_started_at: "2026-11-21T10:00:00Z",
        run_completed_at: null,
        error_count: 0,
        metadata: {},
        duration_ms: null,
      },
      "running",
    ],
    [
      {
        run_started_at: new Date(Date.now() - 120_000).toISOString(),
        run_completed_at: null,
        error_count: 0,
        metadata: { mode: "incremental", status: "running" },
        duration_ms: null,
      },
      "interrupted",
    ],
    [
      {
        run_started_at: new Date().toISOString(),
        run_completed_at: null,
        error_count: 0,
        metadata: { mode: "incremental", status: "running" },
        duration_ms: null,
      },
      "running",
    ],
    [
      {
        run_started_at: "2026-11-21T10:00:00Z",
        run_completed_at: "2026-11-21T10:00:01Z",
        error_count: 1,
        metadata: {},
        duration_ms: 1000,
      },
      "partial",
    ],
    [
      {
        run_started_at: "2026-11-21T10:00:00Z",
        run_completed_at: "2026-11-21T10:00:01Z",
        error_count: 0,
        metadata: {},
        duration_ms: 1000,
      },
      "success",
    ],
  ])(
    "does not require a nonexistent status column or return sensitive metadata",
    async (row, status) => {
      const { readTerminalSyncStatus } = await import("./pro-terminal-admin.server");
      const selects: string[] = [];
      const q: any = {
        select: (s: string) => {
          selects.push(s);
          return q;
        },
        order: () => q,
        limit: async () => ({ data: row ? [row] : [], error: null }),
      };
      const result = await readTerminalSyncStatus({ from: () => q } as any);
      expect(selects[0]?.split(",")).not.toContain("status");
      if (status == null) expect(result).toBeNull();
      else {
        expect(result?.status).toBe(status);
        expect(result).not.toHaveProperty("metadata");
      }
    },
  );
  it("exposes head/backfill latency independently without leaking traces", async () => {
    const { readTerminalSyncStatus } = await import("./pro-terminal-admin.server");
    const row = {
      run_started_at: "2026-11-22T21:00:00Z",
      run_completed_at: "2026-11-22T21:00:05Z",
      error_count: 0,
      metadata: {
        status: "partial", requestCount: 2, headRequests: 1, historyRequests: 1,
        latency: {
          sourceMs: { n: 3, p50: 2207000, p95: 2207000 },
          headSourceMs: { n: 1, p50: 2400, p95: 2400 },
          historySourceMs: { n: 2, p50: 2207000, p95: 2700000 },
        },
        traces: [{ privateAddress: "0x" + "f".repeat(40) }],
      },
    };
    const query = {
      select: () => query,
      order: () => query,
      limit: async () => ({ data: [row], error: null }),
    };
    const status = await readTerminalSyncStatus({ from: () => query } as any);
    expect(status?.latency).toMatchObject({
      head: { n: 1, p50: 2400 },
      history: { n: 2, p50: 2207000 },
    });
    expect(status?.diagnostics).toMatchObject({ headRequests: 1, historyRequests: 1 });
    expect(JSON.stringify(status)).not.toContain("privateAddress");
  });
  it("keeps an explicit failed run distinct from partial and exposes only measured counters", async () => {
    const { readTerminalSyncStatus } = await import("./pro-terminal-admin.server");
    const row = {
      run_started_at: "2026-11-21T10:00:00Z",
      run_completed_at: "2026-11-21T10:00:03Z",
      error_count: 2,
      duration_ms: 3000,
      wallets_processed: 0,
      trades_inserted: 0,
      trades_skipped: 0,
      metadata: {
        status: "error",
        marketsAvailable: 2,
        marketsProcessed: 1,
        tradesReceived: 0,
        errors: ["internal detail"],
        walletsDiscovered: -1,
      },
    };
    const query = {
      select: () => query,
      order: () => query,
      limit: async () => ({ data: [row], error: null }),
    };
    const dto = await readTerminalSyncStatus({
      from: () => query,
    } as unknown as import("./pro-terminal-readers").Db);
    expect(dto).toMatchObject({
      status: "error",
      metrics: {
        marketsAvailable: 2,
        marketsProcessed: 1,
        walletsDiscovered: null,
        walletsProcessed: 0,
        errors: 2,
      },
    });
    expect(JSON.stringify(dto)).not.toContain("internal detail");
  });
});
