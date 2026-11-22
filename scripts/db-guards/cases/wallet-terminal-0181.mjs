// Runs the exact migrations in disposable PostgreSQL/WASM, with no connection to a database service.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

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
    await run();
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
  const foundation = migration("0000_cs2_foundation_schema.sql");
  const appRole = foundation.match(/CREATE TYPE public\.app_role AS ENUM \([^\n]+\);/)?.[0];
  const hasRole = foundation.match(
    /CREATE OR REPLACE FUNCTION public\.has_role\([\s\S]+?\$\$;/,
  )?.[0];
  const roleGrants = migration("0006_restrict_has_role_execute.sql")
    .split("\n")
    .filter((line) => line.includes("FUNCTION public.has_role("));
  assert.ok(appRole && hasRole, "The fixture must use the existing app_role and has_role");
  assert.equal(roleGrants.length, 3, "Use the versioned EXECUTE grants for has_role");
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated NOINHERIT; CREATE ROLE service_role;
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
      AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    ${appRole}
    CREATE TABLE public.user_roles (user_id uuid NOT NULL, role public.app_role NOT NULL, PRIMARY KEY (user_id, role));
    ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
    CREATE POLICY "Own roles select" ON public.user_roles FOR SELECT TO authenticated USING (auth.uid() = user_id);
    ${hasRole}
    ${roleGrants.join("\n")}
    INSERT INTO public.user_roles VALUES ('${member}', 'user'), ('${admin}', 'user'), ('${admin}', 'admin');
    CREATE TABLE public.matches (id uuid PRIMARY KEY);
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
      SELECT id, 'condition', 'a', 'b', 'Equipe A vs Equipe B' FROM public.matches;
    INSERT INTO public.trade_anomalies (wallet_id, condition_id, anomaly_type, score, details)
      SELECT id, 'condition', 'large_trade', 60, '{}' FROM public.wallet_addresses;
    INSERT INTO public.match_anomaly_scores (match_id, score, anomaly_types)
      SELECT id, 60, ARRAY['large_trade'] FROM public.matches;
    INSERT INTO public.wallet_activity_timeline (trade_id, activity_type) SELECT id, 'trade' FROM public.wallet_trades;
    INSERT INTO public.wallet_sync_runs (run_started_at) VALUES (now());
  `),
  );
  await roleAndClaim("authenticated", member, () => assertVisibleRecords(privateTables, 1));
  const before = await snapshot();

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
} finally {
  await db.close();
}
