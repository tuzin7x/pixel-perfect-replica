-- Conferência depois de aplicar 0140/0141 (Auditor v1). Rode como dono (postgres) no SQL editor.
-- 0 linhas = ok. Cada linha é um problema: privilégio indevido, privilégio que falta ao writer,
-- política de escrita em tabela append-only ou guarda 0141 ausente.
WITH ao(t, fill_once) AS (VALUES
  ('pregame_opinions', true), ('value_bets_paper', true), ('bank_bets', true), ('shadow_forecasts', true),
  ('predictions', true), ('arena_picks', true), ('cito_webhook_events', true),
  ('ledger_digests', false), ('ledger_outcome_digests', false), ('ledger_digests_v2', false),
  ('market_kickoff_snapshots', false), ('polymarket_odds_ticks', false), ('arena_coin_grants', false),
  ('fixture_schedule_changes', false), ('cito_series_vetoes', false), ('cito_map_player_stats', false),
  ('cito_odds_observations', false), ('terminal_initial_signals', false)),
present AS (SELECT t, fill_once FROM ao WHERE to_regclass('public.' || t) IS NOT NULL),
want(role, priv, should_have, scope) AS (VALUES
  ('service_role', 'DELETE', false, 'all'), ('service_role', 'TRUNCATE', false, 'all'),
  ('service_role', 'UPDATE', false, 'no_fill_once'), ('service_role', 'UPDATE', true, 'fill_once'),
  ('service_role', 'INSERT', true, 'all'), ('service_role', 'SELECT', true, 'all'),
  ('authenticated', 'INSERT', false, 'all'), ('authenticated', 'UPDATE', false, 'all'),
  ('authenticated', 'DELETE', false, 'all'), ('authenticated', 'TRUNCATE', false, 'all'),
  ('anon', 'INSERT', false, 'all'), ('anon', 'UPDATE', false, 'all'),
  ('anon', 'DELETE', false, 'all'), ('anon', 'TRUNCATE', false, 'all'), ('anon', 'SELECT', false, 'all'))
SELECT 'privilegio' AS tipo, p.t AS tabela, w.role || ' ' || w.priv || CASE WHEN w.should_have THEN ' faltando' ELSE ' indevido' END AS problema
  FROM present p CROSS JOIN want w
 WHERE (w.scope = 'all' OR (w.scope = 'fill_once') = p.fill_once)
   AND has_table_privilege(w.role, 'public.' || p.t, w.priv) IS DISTINCT FROM w.should_have
UNION ALL
SELECT 'politica', pol.tablename, pol.policyname || ' (' || pol.cmd || ' ' || pol.roles::text || ')'
  FROM pg_policies pol JOIN present p ON p.t = pol.tablename
 WHERE pol.schemaname = 'public' AND pol.cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL')
UNION ALL
SELECT 'trigger', 'value_bets_paper', 'guard_value_bet_paper_opp sem a regra 0141 (value_bet_paper_missing_opp_side)'
 WHERE NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'guard_value_bet_paper_opp' AND prosrc LIKE '%value_bet_paper_missing_opp_side%')
ORDER BY 1, 2, 3;
