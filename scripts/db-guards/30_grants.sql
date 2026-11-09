-- Auditor v1 (0140): privileges of the append-only tables. `WHERE false` keeps the row triggers out,
-- so only the privilege check decides (42501 = refused).
GRANT USAGE ON SEQUENCE cito_odds_observations_id_seq TO service_role; -- as in 0100
GRANT USAGE ON SEQUENCE arena_picks_id_seq TO authenticated; -- only the table privilege may refuse below
SET ROLE service_role;
DO $$
DECLARE t text; k text;
BEGIN
  FOREACH t IN ARRAY ARRAY['pregame_opinions','value_bets_paper','bank_bets','shadow_forecasts','predictions','ledger_digests',
    'ledger_outcome_digests','ledger_digests_v2','market_kickoff_snapshots','polymarket_odds_ticks','arena_picks','arena_coin_grants',
    'fixture_schedule_changes','cito_webhook_events','cito_series_vetoes','cito_map_player_stats','cito_odds_observations'] LOOP
    k := CASE WHEN t LIKE 'ledger_%' THEN 'day' ELSE 'id' END;
    PERFORM expect_sql('grants:service_delete:' || t, format('DELETE FROM %I WHERE false', t), false);
    PERFORM expect_sql('grants:service_update:' || t, format('UPDATE %I SET %I = %I WHERE false', t, k, k),
      t IN ('pregame_opinions','value_bets_paper','bank_bets','shadow_forecasts','predictions','arena_picks','cito_webhook_events'));
    PERFORM expect_sql('grants:service_select:' || t, format('SELECT 1 FROM %I WHERE false', t), true);
  END LOOP;
END $$;
-- Writers that must keep working: ON CONFLICT DO NOTHING needs only INSERT.
SELECT expect_sql('grants:service_insert_ignore_duplicates', $$INSERT INTO cito_odds_observations DEFAULT VALUES ON CONFLICT DO NOTHING$$, true);
SELECT expect_sql('grants:service_upsert_do_update_refused', $$INSERT INTO cito_odds_observations (id) VALUES (1) ON CONFLICT (id) DO UPDATE SET id = 1$$, false);
RESET ROLE;
SET ROLE authenticated;
SELECT expect_sql('grants:authenticated_insert_arena_pick', $$INSERT INTO arena_picks DEFAULT VALUES$$, false);
SELECT expect_sql('grants:authenticated_update_arena_pick', $$UPDATE arena_picks SET id = id WHERE false$$, false);
SELECT expect_sql('grants:authenticated_delete_prediction', $$DELETE FROM predictions WHERE false$$, false);
SELECT expect_sql('grants:authenticated_read_arena_pick', $$SELECT 1 FROM arena_picks WHERE false$$, true);
RESET ROLE;
SET ROLE anon;
SELECT expect_sql('grants:anon_read_pregame', $$SELECT 1 FROM pregame_opinions WHERE false$$, false);
RESET ROLE;
