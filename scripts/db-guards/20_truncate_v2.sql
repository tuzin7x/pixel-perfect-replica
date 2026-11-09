-- TRUNCATE: owner hits the trigger; service_role has no privilege.
SELECT expect_sql('truncate:owner_pregame', 'TRUNCATE pregame_opinions', false);
SELECT expect_sql('truncate:owner_cascade_matches', 'TRUNCATE matches CASCADE', false);
SELECT expect_sql('truncate:owner_cito', 'TRUNCATE cito_odds_observations', false);
SELECT expect_sql('truncate:owner_v2', 'TRUNCATE ledger_digests_v2', false);
SET ROLE service_role;
SELECT expect_sql('truncate:service_role_shadow', 'TRUNCATE shadow_forecasts', false);
SELECT expect_sql('truncate:service_role_ticks', 'TRUNCATE polymarket_odds_ticks', false);
SELECT expect_sql('v2:service_insert', $$INSERT INTO ledger_digests_v2 (day, opinions_count, digest, prev_chain, chain) VALUES ('2026-11-08', 1, repeat('a',64), '7x-ledger-genesis-v2', repeat('b',64))$$, true);
SELECT expect_sql('v2:service_update', $$UPDATE ledger_digests_v2 SET opinions_count = 2$$, false);
SELECT expect_sql('v2:service_delete', $$DELETE FROM ledger_digests_v2$$, false);
SELECT expect_sql('v2:before_start', $$INSERT INTO ledger_digests_v2 (day, opinions_count, digest, prev_chain, chain) VALUES ('2026-11-07', 1, repeat('a',64), 'x', repeat('c',64))$$, false);
RESET ROLE;
SELECT expect_sql('v2:owner_update_trigger', $$UPDATE ledger_digests_v2 SET opinions_count = 2$$, false);
SET ROLE anon;
SELECT expect_sql('v2:anon_read', $$SELECT * FROM ledger_digests_v2$$, false);
RESET ROLE;
INSERT INTO test_log SELECT 'privs:no_truncate_left', true, true, string_agg(table_name || ':' || grantee, ','), count(*) = 0
  FROM information_schema.role_table_grants WHERE privilege_type = 'TRUNCATE' AND grantee IN ('service_role','authenticated','anon')
  AND table_name IN ('pregame_opinions','value_bets_paper','bank_bets','shadow_forecasts','predictions','ledger_digests','ledger_outcome_digests','ledger_digests_v2',
    'market_kickoff_snapshots','polymarket_odds_ticks','arena_picks','arena_coin_grants','fixture_schedule_changes','cito_webhook_events','cito_series_vetoes','cito_map_player_stats','cito_odds_observations');
