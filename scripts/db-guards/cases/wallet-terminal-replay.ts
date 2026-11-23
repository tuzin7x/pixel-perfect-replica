import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../../../src/integrations/supabase/types";
import { readRecentWalletTrades } from "../../../src/lib/pro-terminal-readers";
import {
  analyzeLargeMovements,
  DEFAULT_LARGE_TRADE_USD,
  type LargeWalletTrade,
} from "../../../src/features/terminal/lib/terminal-large-movements";
import { marketOutcomeFlows, type FlowTrade } from "../../../src/lib/terminal-market-flow";

type Row = LargeWalletTrade & FlowTrade & { received_at: string; created_at: string };
type Capture = {
  transaction_hash: string;
  condition_id: string;
  address: string;
  side: string;
  size: string | number;
  price: string | number;
  event_at: string;
  observed_at: string;
};
type Sql = {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
};
type ReadRole = <T>(read: () => Promise<T>) => Promise<T>;

/** Production reader and projections over real Postgres/RLS. Only the local REST transport is adapted. */
export async function verifyTerminalReplay(
  db: Sql,
  capture: Capture[],
  roles: Record<"admin" | "member" | "anonymous", ReadRole>,
) {
  const client = createClient<Database>("https://fixture.invalid", "fixture-only", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input);
        assert.equal(url.origin, "https://fixture.invalid");
        assert.equal(url.pathname, "/rest/v1/wallet_trades");
        assert.equal(init?.method ?? "GET", "GET");
        assert.equal(url.searchParams.get("order"), "id.asc");
        const times = url.searchParams.getAll("timestamp");
        const from = times.find((value) => value.startsWith("gte."))?.slice(4);
        const through = times.find((value) => value.startsWith("lte."))?.slice(4);
        const cursor = url.searchParams.get("id");
        const limit = Number(url.searchParams.get("limit"));
        assert.ok(from && through && Number.isInteger(limit) && limit > 0 && limit <= 500);
        assert.ok(!cursor || cursor.startsWith("gt."));
        try {
          const { rows } = await db.query<{ trade: Row }>(
            `SELECT to_jsonb(t) AS trade FROM (
               SELECT id, wallet_id, condition_id, side, size, price, value_usd,
                      "timestamp", outcome_index, outcome, received_at, created_at
                 FROM public.wallet_trades
                WHERE "timestamp" BETWEEN $1 AND $2
                  AND ($3::uuid IS NULL OR id > $3::uuid)
                ORDER BY id LIMIT $4
             ) t`,
            [from, through, cursor?.slice(3) ?? null, limit],
          );
          return Response.json(rows.map(({ trade }) => trade));
        } catch (error) {
          if ((error as { code?: string })?.code !== "42501") throw error;
          return Response.json({ code: "42501", message: "permission denied" }, { status: 403 });
        }
      },
    },
  });
  const rows: Row[] = await roles.admin(() => readRecentWalletTrades(client));
  const readAt = new Date();
  assert.deepEqual(await roles.member(() => readRecentWalletTrades(client)), []);
  await assert.rejects(
    roles.anonymous(() => readRecentWalletTrades(client)),
    { code: "42501" },
  );

  const conditions = new Set(capture.map((trade) => trade.condition_id));
  const observed = rows.filter((row) => conditions.has(row.condition_id));
  assert.equal(observed.length, capture.length, "Use a real capture in the Radar's last 24h");
  const value = (trade: Capture) => Number(trade.size) * Number(trade.price);
  const witness = capture.reduce((largest, trade) =>
    value(trade) > value(largest) ? trade : largest,
  );
  assert.ok(value(witness) >= DEFAULT_LARGE_TRADE_USD, "Choose a real page with a qualifying fill");
  const { rows: linked } = await roles.admin(() =>
    db.query<{ id: string; wallet_id: string }>(
      `SELECT t.id, t.wallet_id FROM public.wallet_trades t
         JOIN public.wallet_addresses a ON a.id = t.wallet_id
        WHERE t.transaction_hash = $1 AND t.condition_id = $2 AND a.address = $3
          AND t.side = $4 AND t.size = $5 AND t.price = $6 AND t."timestamp" = $7`,
      [
        witness.transaction_hash,
        witness.condition_id,
        witness.address,
        witness.side,
        witness.size,
        witness.price,
        witness.event_at,
      ],
    ),
  );
  assert.equal(linked.length, 1);
  const trade = observed.find((row) => row.id === linked[0]?.id);
  assert.ok(trade && trade.wallet_id === linked[0]?.wallet_id);
  assert.equal(new Date(trade.timestamp).toISOString(), witness.event_at);
  assert.equal(new Date(trade.received_at).toISOString(), witness.observed_at);
  const radar = analyzeLargeMovements(observed, DEFAULT_LARGE_TRADE_USD, readAt.getTime());
  assert.ok(trade.wallet_id && radar.wallets.has(trade.wallet_id));
  const largeFill = radar.movements.find(
    (move) =>
      move.kind === (witness.side === "BUY" ? "large-buy" : "large-sell") &&
      move.tradeIds.includes(trade.id),
  );
  assert.ok(largeFill && Math.abs(largeFill.valueUsd - value(witness)) < 0.01);
  const flow = marketOutcomeFlows(
    observed.filter((row) => row.condition_id === witness.condition_id),
  );
  assert.equal(
    flow.count,
    capture.filter((row) => row.condition_id === witness.condition_id).length,
  );
  assert.ok(flow.largestTrade && Math.abs(flow.largestTrade.usd - value(witness)) < 0.01);
  console.log(
    JSON.stringify({
      environment: "isolatedPostgresWithAdaptedRestTransport",
      tradesRead: observed.length,
      qualifyingWallets: radar.wallets.size,
      radarKind: largeFill.kind,
      tradeId: trade.id,
      walletId: trade.wallet_id,
      walletAddress: witness.address,
      transaction: witness.transaction_hash,
      conditionId: witness.condition_id,
      valueUsd: value(witness),
      eventAt: witness.event_at,
      firstObservedAt: witness.observed_at,
      persistedInReplayAt: new Date(trade.created_at).toISOString(),
      applicationReadAt: readAt.toISOString(),
    }),
  );
}
