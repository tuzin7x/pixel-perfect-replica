// Runs the exact migrations in disposable PostgreSQL/WASM, with no connection to a database service.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";

const dir = process.env.PGLITE_DIR;
assert.ok(dir, "Set PGLITE_DIR to a local PGlite installation");
const entry = createRequire(join(dir, "noop.js")).resolve("@electric-sql/pglite");
const { PGlite } = await import(pathToFileURL(entry).href);
const db = new PGlite();
const migration = (name) =>
  readFileSync(new URL(`../../../drizzle/migrations/${name}`, import.meta.url), "utf8");
const member = "00000000-0000-0000-0000-000000000001";
const admin = "00000000-0000-0000-0000-000000000002";
const roleAndClaim = async (role, claim, run) => {
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [claim]);
  await db.exec(`SET ROLE ${role}`);
  try {
    return await run();
  } finally {
    await db.exec("RESET ROLE");
  }
};
const privateTables = [
  "wallet_addresses",
  "wallet_trades",
  "wallet_positions",
  "wallet_analytics",
  "match_market_links",
  "trade_anomalies",
  "match_anomaly_scores",
  "wallet_activity_timeline",
];
const allTables = [...privateTables, "wallet_sync_runs"];
const readOnlyAudit = readFileSync(
  new URL("../../../docs/operations/sql/terminal-wallet-privacy-audit.sql", import.meta.url),
  "utf8",
);

async function assertVisibleRecords(tables, expected) {
  for (const table of tables) {
    const { rows } = await db.query(`SELECT count(*)::int AS total FROM public.${table}`);
    assert.equal(rows[0].total, expected, table);
  }
}

async function assertDeniedRead(tables) {
  for (const table of tables)
    await assert.rejects(db.query(`SELECT * FROM public.${table}`), { code: "42501" }, table);
}

async function snapshot() {
  const records = [];
  for (const table of allTables) {
    const { rows } = await db.query(
      `SELECT to_jsonb(record) AS record FROM public.${table} record`,
    );
    records.push(rows);
  }
  const { rows: grants } = await db.query(
    `SELECT relname, relacl::text AS grants, relrowsecurity, relforcerowsecurity
     FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname = ANY($1::text[])
     ORDER BY relname`,
    [allTables],
  );
  const { rows: policies } = await db.query(
    `SELECT * FROM pg_policies WHERE schemaname = 'public' AND tablename = ANY($1::text[])
     AND policyname <> 'wallet_signed_in_read' ORDER BY tablename, policyname`,
    [allTables],
  );
  return { records, grants, policies };
}

try {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated NOINHERIT; CREATE ROLE service_role;
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
      AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb DEFAULT '{}');
  `);
  await db.exec(migration("0000_cs2_foundation_schema.sql"));
  await db.exec(migration("0005_create_pregame_opinions.sql"));
  await db.exec(migration("0006_restrict_has_role_execute.sql"));
  await db.exec(migration("0034_polymarket_odds_ticks.sql"));
  await db.exec(migration("0056_odds_ticks_depth.sql"));
  const tickProvenance = migration("0150_entity_provenance_columns.sql").match(
    /^ALTER TABLE public\.polymarket_odds_ticks ADD COLUMN[^;]+;/m,
  )?.[0];
  assert.ok(tickProvenance, "Use the versioned tick provenance column");
  await db.exec(tickProvenance);
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${admin}', 'admin@example.invalid');
    INSERT INTO auth.users (id, email) VALUES ('${member}', 'member@example.invalid');
    INSERT INTO public.matches VALUES ('10000000-0000-0000-0000-000000000001');
  `);
  await db.exec(migration("0180_wallet_tracking.sql"));
  await roleAndClaim("service_role", "", () =>
    db.exec(`
    INSERT INTO public.wallet_addresses (address, source) VALUES ('0x${"a".repeat(40)}', 'manual');
    INSERT INTO public.wallet_trades (wallet_id, condition_id, transaction_hash, side, outcome, outcome_index, size, price, timestamp)
      SELECT id, 'condition', 'transaction', 'BUY', 'Equipe A', 0, 5, 0.6, now() FROM public.wallet_addresses;
    INSERT INTO public.wallet_positions (wallet_id, condition_id, token_id, outcome, outcome_index, first_trade_at, position_status)
      SELECT id, 'condition', 'token', 'Equipe A', 0, now(), 'open' FROM public.wallet_addresses;
    INSERT INTO public.wallet_analytics (wallet_id) SELECT id FROM public.wallet_addresses;
    INSERT INTO public.match_market_links (match_id, condition_id, outcome_0_condition, outcome_1_condition, market_name)
      VALUES ('10000000-0000-0000-0000-000000000001', 'condition', 'a', 'b', 'Equipe A vs Equipe B');
    INSERT INTO public.trade_anomalies (wallet_id, condition_id, anomaly_type, score, details)
      SELECT id, 'condition', 'large_trade', 60, '{}' FROM public.wallet_addresses;
    INSERT INTO public.match_anomaly_scores (match_id, score, anomaly_types)
      VALUES ('10000000-0000-0000-0000-000000000001', 60, ARRAY['large_trade']);
    INSERT INTO public.wallet_activity_timeline (trade_id, activity_type) SELECT id, 'trade' FROM public.wallet_trades;
    INSERT INTO public.wallet_sync_runs (run_started_at) VALUES (now());
  `),
  );
  await roleAndClaim("authenticated", member, () => assertVisibleRecords(privateTables, 1));
  await db.exec(readOnlyAudit);
  const before = await snapshot();

  // Failure on the last policy must roll back the alterations to all earlier tables.
  await db.exec(
    "ALTER POLICY wallet_signed_in_read ON public.wallet_activity_timeline RENAME TO local_drift",
  );
  await assert.rejects(db.exec(migration("0181_wallet_terminal_private_reads.sql")), {
    code: "42704",
  });
  await db.exec("ROLLBACK");
  await roleAndClaim("authenticated", member, () => assertVisibleRecords(privateTables, 1));
  await db.exec(
    "ALTER POLICY local_drift ON public.wallet_activity_timeline RENAME TO wallet_signed_in_read",
  );
  await db.exec(migration("0181_wallet_terminal_private_reads.sql"));

  await roleAndClaim("anon", "", async () => {
    await assertDeniedRead(allTables);
    await assert.rejects(db.query("SELECT public.has_role(auth.uid(), 'admin')"), {
      code: "42501",
    });
  });
  await roleAndClaim("authenticated", "", () => assertVisibleRecords(privateTables, 0));
  await roleAndClaim("authenticated", member, async () => {
    await assertVisibleRecords(privateTables, 0);
    await assertDeniedRead(["wallet_sync_runs"]);
  });
  await roleAndClaim("authenticated", admin, async () => {
    await assertVisibleRecords(privateTables, 1);
    await assertDeniedRead(["wallet_sync_runs"]);
    await assert.rejects(db.query("UPDATE public.wallet_addresses SET alias = 'forbidden'"), {
      code: "42501",
    });
  });
  assert.deepEqual(await snapshot(), before, "0181 must preserve rows, grants and other policies");
  await roleAndClaim("service_role", "", async () => {
    await assertVisibleRecords(allTables, 1);
    await db.exec("UPDATE public.wallet_addresses SET alias = 'Still auditable'");
    await assertVisibleRecords(["wallet_activity_timeline"], 2);
    await assert.rejects(db.exec("UPDATE public.wallet_trades SET price = 0.9"), { code: "23514" });
    await assert.rejects(db.exec("DELETE FROM public.wallet_trades"), { code: "23514" });
    await assert.rejects(db.exec("TRUNCATE public.wallet_activity_timeline"), { code: "23514" });
  });
  console.log(
    "0181 local passou nas oito tabelas protegidas, preservou os logs e os bloqueios de mutação",
  );

  // The production-like role bypasses RLS. Keep the preceding policy checks under a non-bypass role.
  await db.exec(`
    ALTER ROLE service_role BYPASSRLS;
    CREATE FUNCTION public.guard_terminal_initial_signal() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
  `);
  await assert.rejects(db.exec(migration("0182_terminal_initial_signals.sql")), { code: "42723" });
  await db.exec("ROLLBACK");
  const { rows: absent } = await db.query(
    "SELECT to_regclass('public.terminal_initial_signals') AS relation",
  );
  assert.equal(absent[0].relation, null);
  await db.exec("DROP FUNCTION public.guard_terminal_initial_signal()");
  await db.exec(migration("0182_terminal_initial_signals.sql"));
  await db.exec(migration("0183_wallet_incremental_checkpoint.sql"));
  const readiness = async (privateReads, storage = true) =>
    roleAndClaim("service_role", "", async () => {
      const { rows } = await db.query("SELECT public.wallet_incremental_preflight() AS ready");
      assert.deepEqual(rows[0].ready, { privateReads, storage });
    });
  await readiness(true);
  await db.exec(readOnlyAudit);
  await db.exec("ALTER POLICY wallet_signed_in_read ON public.wallet_trades USING (true)");
  await readiness(false);
  await db.exec(migration("0181_wallet_terminal_private_reads.sql"));
  await db.exec(`
    CREATE ROLE wallet_reader_fixture;
    GRANT wallet_reader_fixture TO authenticated;
    CREATE POLICY wallet_extra_read ON public.wallet_trades FOR SELECT TO wallet_reader_fixture USING (true);
  `);
  await readiness(false);
  await db.exec("DROP POLICY wallet_extra_read ON public.wallet_trades");
  await db.exec(
    "CREATE POLICY wallet_extra_read ON public.wallet_trades FOR SELECT TO PUBLIC USING (true)",
  );
  await readiness(false);
  await db.exec("DROP POLICY wallet_extra_read ON public.wallet_trades");
  await db.exec("REVOKE UPDATE ON public.wallet_incremental_checkpoints FROM service_role");
  await readiness(true, false);
  await db.exec("GRANT UPDATE ON public.wallet_incremental_checkpoints TO service_role");
  await readiness(true);
  await db.exec("BEGIN");
  await db.exec(`
    DROP INDEX public.wallet_trades_unique_idx;
    CREATE UNIQUE INDEX wallet_trades_unique_idx ON public.wallet_trades (id) NULLS NOT DISTINCT;
  `);
  await readiness(true, false);
  await db.exec("ROLLBACK");
  await roleAndClaim("authenticated", admin, async () => {
    await assertDeniedRead(["wallet_incremental_checkpoints"]);
    await assert.rejects(db.query("SELECT public.wallet_incremental_preflight()"), {
      code: "42501",
    });
    await assert.rejects(db.query("SELECT public.wallet_append_incremental_page('', NULL, '[]')"), {
      code: "42501",
    });
  });
  await roleAndClaim("anon", "", async () => {
    await assertDeniedRead(["wallet_incremental_checkpoints"]);
    await assert.rejects(db.query("SELECT public.wallet_incremental_preflight()"), {
      code: "42501",
    });
  });

  const capturePath = process.env.WALLET_PUBLIC_TRADE_CAPTURE;
  const publicFills = capturePath ? JSON.parse(readFileSync(capturePath, "utf8")).trades : [];
  const sample = publicFills.length
    ? publicFills.map(({ key, trade }) => ({
        fill_key: key,
        address: trade.proxy_wallet,
        transaction_hash: trade.transaction_hash,
        condition_id: trade.condition_id,
        token_id: trade.token_id || null,
        side: trade.side,
        outcome_index: trade.outcome_index,
        outcome: trade.outcome,
        size: trade.size,
        price: trade.price,
        event_at: trade.timestamp,
        log_index: trade.log_index,
        observed_at: trade.receivedAt,
        observed_latency_ms: trade.observedLatencyMs,
        metadata: {
          source_id: trade.source_id,
          source_url: trade.source_url,
          fetched_at: trade.fetched_at,
        },
      }))
    : [
        {
          fill_key: "fixture-fill",
          address: `0x${"c".repeat(40)}`,
          transaction_hash: "fixture-transaction",
          condition_id: "fixture-condition",
          outcome: "A",
          outcome_index: 0,
          side: "BUY",
          size: 5,
          price: 0.6,
          event_at: "2026-11-21T00:00:00Z",
          observed_at: "2026-11-21T00:00:01Z",
          observed_latency_ms: 1000,
          metadata: {},
        },
      ];
  assert.ok(!capturePath || publicFills.length > 0, "Provide an actual capture with fills");
  await roleAndClaim("service_role", "", async () => {
    const lease = randomUUID();
    const contender = randomUUID();
    const append = (owner, rows) =>
      db.query(
        "SELECT * FROM public.wallet_append_incremental_page('fixture', $1, $2) ORDER BY fill_key",
        [owner, JSON.stringify(rows)],
      );
    await db.query(
      `INSERT INTO public.wallet_incremental_checkpoints(scope_id, lease_id, lease_until)
      VALUES ('fixture', $1, now() + interval '45 seconds')`,
      [lease],
    );
    const claim = (owner) =>
      db.query(
        `UPDATE public.wallet_incremental_checkpoints
          SET lease_id = $1, lease_until = now() + interval '45 seconds'
        WHERE scope_id = 'fixture' AND lease_until <= now()
        RETURNING lease_id`,
        [owner],
      );
    assert.deepEqual((await claim(contender)).rows, []);
    await assert.rejects(append(contender, sample.slice(0, 1)), /wallet_incremental_lease_lost/);
    for (let i = 0; i < sample.length; i += 100) {
      const page = sample.slice(i, i + 100);
      const { rows } = await append(lease, page);
      assert.equal(rows.length, page.length);
      assert.ok(rows.every((row) => row.inserted === true));
      const replay = await append(lease, page);
      assert.deepEqual(
        replay.rows,
        rows.map((row) => ({ ...row, inserted: false })),
      );
      const observed = new Map(
        page.map((row) => [row.fill_key, new Date(row.observed_at).toISOString()]),
      );
      assert.ok(rows.every((row) => row.received_at.toISOString() === observed.get(row.fill_key)));
    }
    await db.exec(
      "UPDATE public.wallet_incremental_checkpoints SET lease_until = now() WHERE scope_id = 'fixture'",
    );
    assert.deepEqual((await claim(contender)).rows, [{ lease_id: contender }]);
    await assert.rejects(append(lease, sample.slice(0, 1)), /wallet_incremental_lease_lost/);
    const resumed = await append(contender, sample.slice(0, 1));
    assert.equal(resumed.rows[0]?.inserted, false);
    await assertVisibleRecords(["wallet_trades"], 1 + sample.length);
  });
  console.log(
    `0183 local passou no portão, privilégios, lease e replay de ${sample.length} fills ${capturePath ? "públicos" : "de fixture"}`,
  );

  await assert.rejects(db.exec(migration("0183_wallet_incremental_checkpoint.sql")), {
    code: "42P07",
  });
  await db.exec("ROLLBACK");
  await readiness(true);
  await assertVisibleRecords(["wallet_trades"], 1 + sample.length);
  await assertVisibleRecords(["wallet_incremental_checkpoints"], 1);

  if (process.env.WALLET_TERMINAL_HTTP_PROOF === "1") {
    assert.ok(capturePath && publicFills.length, "Use WALLET_PUBLIC_TRADE_CAPTURE with real data");
    const { verifyTerminalReplay } = await import("./wallet-terminal-replay.ts");
    await verifyTerminalReplay(db, sample, {
      admin: (read) => roleAndClaim("authenticated", admin, read),
      member: (read) => roleAndClaim("authenticated", member, read),
      anonymous: (read) => roleAndClaim("anon", "", read),
    });
  }

  const teamA = "20000000-0000-0000-0000-000000000001";
  const teamB = "20000000-0000-0000-0000-000000000002";
  const matchId = "30000000-0000-0000-0000-000000000001";
  const condition = `0x${"b".repeat(64)}`;
  await roleAndClaim("service_role", "", async () => {
    await db.exec(`
      INSERT INTO public.teams (id, name, slug) VALUES ('${teamA}', 'A', 'a'), ('${teamB}', 'B', 'b');
      INSERT INTO public.matches (id, scheduled_at, format, team1_id, team2_id)
        VALUES ('${matchId}', now() + interval '1 hour', 'BO3', '${teamA}', '${teamB}');
      INSERT INTO public.polymarket_odds_ticks
        (id, match_id, market_id, scheduled_at, observed_at, team1_id, team2_id, tradeable,
         team1_bid, team1_ask, team2_bid, team2_ask)
      SELECT prices.id, m.id, '4964022', m.scheduled_at, now() - prices.age, m.team1_id, m.team2_id,
             true, prices.bid1, prices.ask1, prices.bid2, prices.ask2
        FROM public.matches m CROSS JOIN (VALUES
          (1, interval '10 minutes', 0.49, 0.51, 0.49, 0.51),
          (2, interval '10 seconds', 0.57, 0.59, 0.41, 0.43)
        ) AS prices(id, age, bid1, ask1, bid2, ask2) WHERE m.id = '${matchId}';
    `);
    const insert = `
      INSERT INTO public.terminal_initial_signals
        (condition_id, match_id, market_id, scheduled_at, market_start_at, format, team1_id, team2_id,
         selected_team_id, outcome, book_price, score, observed_at, opening_tick_id, quote_tick_id,
         opening_team1_mid, opening_team2_mid, quote_team1_mid, quote_team2_mid, source_url, fetched_at)
      SELECT $1, match_id, market_id, scheduled_at, scheduled_at, 'BO3', team1_id, team2_id, team1_id,
             'A', team1_ask, 80, clock_timestamp(), 1, id, 0.50, 0.50, 0.58, 0.42,
             'https://polymarket.com/event/cs2-a-b', fetched_at
        FROM public.polymarket_odds_ticks WHERE id = 2
      ON CONFLICT (condition_id) DO NOTHING RETURNING condition_id, recorded_at`;
    const { rows: recorded } = await db.query(insert, [condition]);
    assert.equal(recorded[0]?.condition_id, condition);
    assert.equal((await db.query(insert, [condition])).rows.length, 0);
    const { rows: reread } = await db.query(
      "SELECT condition_id, recorded_at FROM public.terminal_initial_signals",
    );
    assert.deepEqual(reread, recorded);
  });
  await roleAndClaim("authenticated", admin, () =>
    assertVisibleRecords(["terminal_initial_signals"], 1),
  );
  await roleAndClaim("authenticated", member, () =>
    assertVisibleRecords(["terminal_initial_signals"], 0),
  );
  await roleAndClaim("anon", "", () => assertDeniedRead(["terminal_initial_signals"]));
  await assertVisibleRecords(["pregame_opinions"], 0);
  console.log(
    "Cadeia local 0180 → 0181 → 0182 passou com as tabelas e os ticks versionados e dois cenários de rollback",
  );
} finally {
  await db.close();
}
