// Migration 0150 is metadata only (Engenheiro de Dados v1, critério 6): on a real
// PostgreSQL 16 (PGlite, in memory) with the 12 tables, old rows and append-only
// triggers that raise on UPDATE, it checks relfilenode before/after (a rewrite
// changes it), attmissingval of the constant source_id, NULL provenance on old rows,
// DEFAULT now() only on new rows, and that no trigger fired. Never touches production.
// PGlite is not a project dependency (zero custo / sem dependência nova): install it
// OUTSIDE the repo
//   mkdir /tmp/pgl && cd /tmp/pgl && echo {} > package.json && bun add @electric-sql/pglite@0.2.17
// then, from the repo root:  PGLITE_DIR=/tmp/pgl bun scripts/db-guards/provenance-0150.ts
import { readFileSync } from "node:fs";

const dir = process.env.PGLITE_DIR;
if (!dir) throw new Error("PGLITE_DIR não definido (veja o cabeçalho)");
const { PGlite } = await import(dir + "/node_modules/@electric-sql/pglite/dist/index.js");

const mig = readFileSync(new URL("../../drizzle/migrations/0150_entity_provenance_columns.sql", import.meta.url), "utf8");
const db = new PGlite();
const tables: Record<string, string> = {
  liquipedia_map_results: "id serial primary key, page_title text not null, source_url text not null, fetched_at timestamptz not null default now()",
  liquipedia_map_vetoes: "id serial primary key, page_title text not null, fetched_at timestamptz not null default now()",
  valve_ranking_entries: "published_on date, position int, source_url text not null, fetched_at timestamptz not null default now(), primary key(published_on, position)",
  polymarket_odds_ticks: "id bigserial primary key, observed_at timestamptz not null, source text not null default 'polymarket', source_url text, fetched_at timestamptz not null default now()",
  market_kickoff_snapshots: "id uuid primary key default gen_random_uuid(), source text not null, market_url text, observed_at timestamptz not null",
  fixture_schedule_changes: "id bigserial primary key, source text not null default 'pandascore', observed_at timestamptz not null default now()",
  pandascore_roster_observations: "id uuid primary key default gen_random_uuid(), observed_at timestamptz not null default now(), source_url text not null",
  faceit_player_snapshots: "id uuid primary key default gen_random_uuid(), observed_at timestamptz not null default now(), source_url text not null",
  faceit_team_snapshots: "id uuid primary key default gen_random_uuid(), observed_at timestamptz not null default now(), source_url text not null",
  faceit_webhook_events: "id uuid primary key default gen_random_uuid(), source_url text, fetched_at timestamptz",
  match_maps: "id uuid primary key default gen_random_uuid(), source_id text, fetched_at timestamptz",
  map_pool_periods: "id uuid primary key default gen_random_uuid(), source_id text, source_url text",
};
await db.exec(`CREATE FUNCTION reject_changes() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'append-only %', TG_TABLE_NAME; END $$;`);
for (const [t, cols] of Object.entries(tables)) {
  await db.exec(`CREATE TABLE public.${t} (${cols});`);
  await db.exec(`CREATE TRIGGER no_update BEFORE UPDATE OR DELETE ON public.${t} FOR EACH ROW EXECUTE FUNCTION reject_changes();`);
}
// Old rows.
await db.exec(`
INSERT INTO liquipedia_map_results(page_title, source_url) SELECT 'p'||g, 'u' FROM generate_series(1,2000) g;
INSERT INTO liquipedia_map_vetoes(page_title) VALUES ('p');
INSERT INTO valve_ranking_entries(published_on, position, source_url) SELECT date '2026-01-05', g, 'u' FROM generate_series(1,500) g;
INSERT INTO polymarket_odds_ticks(observed_at, source_url) SELECT now(), 'u' FROM generate_series(1,2000) g;
INSERT INTO market_kickoff_snapshots(source, market_url, observed_at) VALUES ('polymarket', 'https://polymarket.com/event/x', now() - interval '1 day');
INSERT INTO fixture_schedule_changes DEFAULT VALUES;
INSERT INTO pandascore_roster_observations(source_url) VALUES ('u');
INSERT INTO faceit_player_snapshots(source_url) VALUES ('u');
INSERT INTO faceit_team_snapshots(source_url) VALUES ('u');
INSERT INTO faceit_webhook_events DEFAULT VALUES;
INSERT INTO match_maps DEFAULT VALUES;
INSERT INTO map_pool_periods DEFAULT VALUES;`);
const names = Object.keys(tables);
const nodes = async () => Object.fromEntries((await db.query(
  `SELECT relname, relfilenode FROM pg_class WHERE relname = ANY($1)`, [names])).rows.map((r: any) => [r.relname, r.relfilenode]));
const before = await nodes();
// pglite has no pg_stat_statements; xact count of row changes via pg_stat_xact_user_tables
await db.exec(mig.replace("NOTIFY pgrst, 'reload schema';", ""));
const after = await nodes();
const rewritten = names.filter((n) => before[n] !== after[n]);
console.log("version", (await db.query("select version()")).rows[0]);
console.log("rewritten tables:", rewritten.length ? rewritten : "none (relfilenode unchanged in all 12)");
const missing = await db.query(`SELECT c.relname, a.attname, a.atthasmissing, a.attmissingval::text
  FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid WHERE c.relname = ANY($1) AND a.attname IN ('source_id','source_url','fetched_at') AND a.attnum > 0 ORDER BY 1, 2`, [names]);
console.table(missing.rows);
const old = await db.query(`SELECT
  (SELECT count(*) FROM liquipedia_map_results WHERE source_id='liquipedia') lmr_src,
  (SELECT count(*) FROM polymarket_odds_ticks WHERE source_id='polymarket') ticks_src,
  (SELECT count(*) FROM valve_ranking_entries WHERE source_id='valve') vrs_src,
  (SELECT fetched_at IS NULL FROM market_kickoff_snapshots LIMIT 1) mks_old_fetched_null,
  (SELECT source_url IS NULL FROM market_kickoff_snapshots LIMIT 1) mks_old_url_null,
  (SELECT fetched_at IS NULL FROM fixture_schedule_changes LIMIT 1) fsc_old_fetched_null,
  (SELECT fetched_at IS NULL FROM pandascore_roster_observations LIMIT 1) pro_old_fetched_null`);
console.log("old rows:", old.rows[0]);
await db.exec(`INSERT INTO fixture_schedule_changes(source_url) VALUES ('https://api.pandascore.co/csgo/matches/1');
  INSERT INTO pandascore_roster_observations(source_url) VALUES ('u2');`);
const neu = await db.query(`SELECT (SELECT fetched_at IS NOT NULL FROM fixture_schedule_changes ORDER BY id DESC LIMIT 1) fsc_new_default,
  (SELECT count(*) FILTER (WHERE fetched_at IS NOT NULL) FROM pandascore_roster_observations) pro_with_fetched,
  (SELECT source_id FROM fixture_schedule_changes ORDER BY id DESC LIMIT 1) fsc_new_src`);
console.log("new rows:", neu.rows[0]);
console.log("append-only triggers fired: none (any UPDATE would have raised 'append-only')");
if (rewritten.length || old.rows[0].mks_old_fetched_null !== true || neu.rows[0].fsc_new_default !== true) { console.error("FALHOU"); process.exit(1); }
console.log("OK: 0150 só de metadados");
