import { afterEach, describe, expect, it, vi } from "vitest";
import { deliverTerminalWalletNotifications } from "./terminal-alert-delivery.server";

const now = Date.parse("2026-11-22T19:30:00Z");
const id = "123e4567-e89b-12d3-a456-426614174000";
const condition = "0x" + "a".repeat(64);
const matchId = "223e4567-e89b-12d3-a456-426614174000";
const walletId = "323e4567-e89b-12d3-a456-426614174000";
const adminId = "423e4567-e89b-12d3-a456-426614174000";

type TestRow = Record<string, unknown>;
function memoryDb(overrides: Record<string, TestRow[]> = {}) {
  const writes: Array<{ rows: unknown[]; options: Record<string, unknown> }> = [];
  const reads: string[] = [];
  const tables: Record<string, TestRow[]> = {
    trade_anomalies: [{
      id, condition_id: condition, wallet_id: walletId, score: 85,
      detected_at: new Date(now - 10_000).toISOString(),
      details: {
        scoreVersion: "wallet-movement-v2", movementKind: "large-buy",
        movementUsd: 8_000, transactionCount: 1, tradeCount: 1,
        lastTradeAt: new Date(now - 15_000).toISOString(),
        evidenceScope: "current_provider_window", providerPageTruncated: false,
      },
    }],
    match_market_links: [{ condition_id: condition, match_id: matchId, market_name: "Equipe A vs Equipe B" }],
    matches: [{ id: matchId, status: "live" }],
    wallet_addresses: [{ id: walletId, address: "0x" + "b".repeat(40), alias: "Carteira Alfa" }],
    user_roles: [{ user_id: adminId, role: "admin" }],
    profiles: [{ id: adminId }],
    ...overrides,
  };
  return {
    writes, reads,
    db: {
      from(table: string) {
        reads.push(table);
        const chain = {
          select: (_: string) => chain,
          eq: (_: string, __: unknown) => chain,
          gte: (_: string, __: unknown) => chain,
          lte: (_: string, __: unknown) => chain,
          in: (_: string, __: unknown[]) => chain,
          order: (_: string, __: unknown) => chain,
          limit: (_: number) => chain,
          upsert: (rows: unknown[], options: Record<string, unknown>) => {
            writes.push({ rows, options });
            return chain;
          },
          abortSignal: async (_: AbortSignal) => ({
            data: tables[table] ?? [], error: null,
          }),
        };
        return chain;
      },
    },
  };
}

afterEach(() => { vi.unstubAllEnvs(); });

describe("existing wallet sync -> terminal notification bridge", () => {
  it("is opt-in and never reads admin tables when disabled", async () => {
    vi.stubEnv("TERMINAL_WALLET_NOTIFICATIONS_ENABLED", "false");
    const memory = memoryDb();
    expect(await deliverTerminalWalletNotifications(memory.db as never, now)).toEqual({
      status: "disabled", eligible: 0, queued: 0,
    });
    expect(memory.reads).toEqual([]);
    expect(memory.writes).toEqual([]);
  });

  it("enqueues one idempotent notification to admins only for a verified live match", async () => {
    vi.stubEnv("TERMINAL_WALLET_NOTIFICATIONS_ENABLED", "true");
    const memory = memoryDb();
    const result = await deliverTerminalWalletNotifications(memory.db as never, now);
    expect(result).toEqual({ status: "queued", eligible: 1, queued: 1 });
    expect(memory.writes).toHaveLength(1);
    expect(memory.writes[0]!.options).toMatchObject({
      onConflict: "user_id,dedupe_key", ignoreDuplicates: true,
    });
    expect(memory.writes[0]!.rows).toEqual([expect.objectContaining({
      user_id: adminId, kind: "system", link: "/pro-terminal/anomaly",
      dedupe_key: expect.stringContaining(id),
      title: expect.stringContaining("Equipe A vs Equipe B"),
      body: expect.stringContaining("Carteira Alfa"),
    })]);
    await deliverTerminalWalletNotifications(memory.db as never, now);
    expect(memory.writes[1]!.rows).toEqual(memory.writes[0]!.rows);
  });

  it("fails closed on contradictory market links and on finished matches", async () => {
    vi.stubEnv("TERMINAL_WALLET_NOTIFICATIONS_ENABLED", "true");
    const ambiguous = memoryDb({ match_market_links: [
      { condition_id: condition, match_id: matchId },
      { condition_id: condition, match_id: "another-match" },
    ] });
    expect((await deliverTerminalWalletNotifications(ambiguous.db as never, now)).status).toBe("idle");
    expect(ambiguous.writes).toHaveLength(0);
    const finished = memoryDb({ matches: [] });
    expect((await deliverTerminalWalletNotifications(finished.db as never, now)).status).toBe("idle");
    expect(finished.writes).toHaveLength(0);
  });

  it("does not send to non-admins or create notifications without a verified wallet", async () => {
    vi.stubEnv("TERMINAL_WALLET_NOTIFICATIONS_ENABLED", "true");
    const noAdmin = memoryDb({ user_roles: [] });
    expect((await deliverTerminalWalletNotifications(noAdmin.db as never, now)).status).toBe("idle");
    expect(noAdmin.writes).toHaveLength(0);
    const noWallet = memoryDb({ wallet_addresses: [] });
    expect((await deliverTerminalWalletNotifications(noWallet.db as never, now)).status).toBe("idle");
    expect(noWallet.writes).toHaveLength(0);
  });

  it("does not send stale, partial or weak alerts, or unknown markets", async () => {
    vi.stubEnv("TERMINAL_WALLET_NOTIFICATIONS_ENABLED", "true");
    const stale = memoryDb({ trade_anomalies: [] });
    expect((await deliverTerminalWalletNotifications(stale.db as never, now)).status).toBe("idle");
    expect(stale.writes).toHaveLength(0);
    const unlinked = memoryDb({ match_market_links: [] });
    expect((await deliverTerminalWalletNotifications(unlinked.db as never, now)).status).toBe("idle");
    expect(unlinked.writes).toHaveLength(0);
  });
});
