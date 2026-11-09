-- Provenance on every entity table (rubrica v1, Engenheiro de Dados, critério 6;
-- AGENTS.md: "every stored entity carries source_id, source_url, fetched_at").
--
-- METADATA ONLY. Sizes read on 2026-11-09 (pg_total_relation_size, production):
--   liquipedia_map_results 3984 kB (5942 rows)   valve_ranking_entries 2968 kB (8203)
--   polymarket_odds_ticks  2416 kB (7877)        faceit_player_snapshots 1064 kB (436)
--   pandascore_roster_observations 352 kB (468)  market_kickoff_snapshots 120 kB (154)
--   fixture_schedule_changes 64 kB (28)          liquipedia_map_vetoes 32 kB (0)
--   faceit_webhook_events 32 kB (0)              faceit_team_snapshots 24 kB (0)
--   match_maps 24 kB (0)                         map_pool_periods 16 kB (0)
-- Rules followed (owner: critical production changes need approval, so nothing here
-- rewrites a table or touches a row):
--   * source_id: ADD COLUMN ... NOT NULL DEFAULT '<constant>'. On PostgreSQL >= 11 a
--     constant default is stored in the catalog (attmissingval): no rewrite, no scan,
--     no UPDATE, so the append-only triggers (which refuse UPDATE) never fire and the
--     old rows read the constant, which is true for them (one provider per table).
--   * source_url / fetched_at that vary per row: plain nullable ADD COLUMN (catalog
--     only). Old rows stay NULL; the writers fill them from now on. fetched_at gets
--     DEFAULT now() in a SEPARATE statement, which only affects future INSERTs (a
--     default given inside ADD COLUMN would stamp every old row with this migration's
--     time, a false fetch time).
--   * No GENERATED STORED, no ALTER TYPE / SET DATA TYPE, no UPDATE, no new
--     constraint or index (any of those would rewrite or scan).
-- Old-row equivalents (also in COMMENT ON COLUMN and AGENTS.md):
--   market_kickoff_snapshots: source_url <- market_url, fetched_at <- observed_at
--   fixture_schedule_changes: source_url <- matches.source_url of match_id,
--                             fetched_at <- observed_at (server clock at insert)
--   pandascore_roster_observations / faceit_*_snapshots: fetched_at <- observed_at
--   liquipedia_map_vetoes: source_url <- liquipedia_map_results.source_url of the
--                          same (page_title, match_key)  (table empty today)
-- Locks: each ALTER takes a brief ACCESS EXCLUSIVE lock; lock_timeout makes it fail
-- fast instead of queueing behind a long read and blocking the writers.
SET lock_timeout = '5s';

-- Liquipedia map results / vetoes (liquipedia-maps.server.ts)
ALTER TABLE public.liquipedia_map_results ADD COLUMN IF NOT EXISTS source_id text NOT NULL DEFAULT 'liquipedia';
ALTER TABLE public.liquipedia_map_vetoes ADD COLUMN IF NOT EXISTS source_id text NOT NULL DEFAULT 'liquipedia';
ALTER TABLE public.liquipedia_map_vetoes ADD COLUMN IF NOT EXISTS source_url text;
COMMENT ON COLUMN public.liquipedia_map_vetoes.source_url IS
  'Revision URL of the Liquipedia page (curid+oldid). NULL only for rows written before migration 0150: use liquipedia_map_results.source_url of the same page_title/match_key.';

-- Valve VRS archive (valve-archive.server.ts; raw.githubusercontent.com ValveSoftware)
ALTER TABLE public.valve_ranking_entries ADD COLUMN IF NOT EXISTS source_id text NOT NULL DEFAULT 'valve';

-- Polymarket odds series (odds-ticks.server.ts); `source` stays for old readers
ALTER TABLE public.polymarket_odds_ticks ADD COLUMN IF NOT EXISTS source_id text NOT NULL DEFAULT 'polymarket';

-- Polymarket kickoff snapshot (market-snapshots.server.ts); append-only
ALTER TABLE public.market_kickoff_snapshots ADD COLUMN IF NOT EXISTS source_id text NOT NULL DEFAULT 'polymarket';
ALTER TABLE public.market_kickoff_snapshots ADD COLUMN IF NOT EXISTS source_url text;
ALTER TABLE public.market_kickoff_snapshots ADD COLUMN IF NOT EXISTS fetched_at timestamptz;
ALTER TABLE public.market_kickoff_snapshots ALTER COLUMN fetched_at SET DEFAULT now();
COMMENT ON COLUMN public.market_kickoff_snapshots.source_url IS
  'Polymarket event URL. NULL only for rows written before migration 0150: use market_url.';
COMMENT ON COLUMN public.market_kickoff_snapshots.fetched_at IS
  'When the order book was read. NULL only for rows written before migration 0150: use observed_at.';

-- Kickoff history (schedule-changes.server.ts); append-only
ALTER TABLE public.fixture_schedule_changes ADD COLUMN IF NOT EXISTS source_id text NOT NULL DEFAULT 'pandascore';
ALTER TABLE public.fixture_schedule_changes ADD COLUMN IF NOT EXISTS source_url text;
ALTER TABLE public.fixture_schedule_changes ADD COLUMN IF NOT EXISTS fetched_at timestamptz;
ALTER TABLE public.fixture_schedule_changes ALTER COLUMN fetched_at SET DEFAULT now();
COMMENT ON COLUMN public.fixture_schedule_changes.source_url IS
  'PandaScore URL of the fixture. NULL only for rows written before migration 0150: use matches.source_url of match_id.';
COMMENT ON COLUMN public.fixture_schedule_changes.fetched_at IS
  'When the PandaScore response with the new kickoff was received. NULL only for rows written before migration 0150: use observed_at.';

-- PandaScore roster observations (engine/pandascore-rosters.server.ts); immutable
ALTER TABLE public.pandascore_roster_observations ADD COLUMN IF NOT EXISTS source_id text NOT NULL DEFAULT 'pandascore';
ALTER TABLE public.pandascore_roster_observations ADD COLUMN IF NOT EXISTS fetched_at timestamptz;
ALTER TABLE public.pandascore_roster_observations ALTER COLUMN fetched_at SET DEFAULT now();
COMMENT ON COLUMN public.pandascore_roster_observations.fetched_at IS
  'When the PandaScore roster response was received. NULL only for rows written before migration 0150: use observed_at (same instant).';

-- FACEIT snapshots (engine/enrichment-jobs.server.ts); immutable
ALTER TABLE public.faceit_player_snapshots ADD COLUMN IF NOT EXISTS source_id text NOT NULL DEFAULT 'faceit';
ALTER TABLE public.faceit_player_snapshots ADD COLUMN IF NOT EXISTS fetched_at timestamptz;
ALTER TABLE public.faceit_player_snapshots ALTER COLUMN fetched_at SET DEFAULT now();
COMMENT ON COLUMN public.faceit_player_snapshots.fetched_at IS
  'When the FACEIT response was received. NULL only for rows written before migration 0150: use observed_at (same instant).';
ALTER TABLE public.faceit_team_snapshots ADD COLUMN IF NOT EXISTS source_id text NOT NULL DEFAULT 'faceit';
ALTER TABLE public.faceit_team_snapshots ADD COLUMN IF NOT EXISTS fetched_at timestamptz;
ALTER TABLE public.faceit_team_snapshots ALTER COLUMN fetched_at SET DEFAULT now();
COMMENT ON COLUMN public.faceit_team_snapshots.fetched_at IS
  'When the FACEIT response was received. NULL only for rows written before migration 0150: use observed_at (same instant).';

-- FACEIT webhook receipts (faceit-webhook.server.ts)
ALTER TABLE public.faceit_webhook_events ADD COLUMN IF NOT EXISTS source_id text NOT NULL DEFAULT 'faceit';

-- Foundation tables still without a writer (0 rows)
ALTER TABLE public.match_maps ADD COLUMN IF NOT EXISTS source_url text;
ALTER TABLE public.map_pool_periods ADD COLUMN IF NOT EXISTS fetched_at timestamptz;

RESET lock_timeout;

NOTIFY pgrst, 'reload schema';
