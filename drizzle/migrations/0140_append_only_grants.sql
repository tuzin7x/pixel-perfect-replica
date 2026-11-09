-- Auditor v1 (rubrica, critério 5), 2026-11-09: privilégios das tabelas append-only.
-- 0113 tirou TRUNCATE; DELETE e UPDATE continuavam concedidos ao service_role (e o
-- `authenticated` ainda tinha INSERT em arena_picks). Os triggers por linha já recusam
-- essas escritas; aqui o próprio privilégio some, como segunda barreira.
--
-- Verificado antes (2026-11-09):
--   * nenhum código chama .delete() nessas tabelas; os .upsert() usam
--     ignoreDuplicates: true (INSERT ... ON CONFLICT DO NOTHING, só precisa de INSERT);
--   * .update() existe apenas nas colunas fill-once de pregame_opinions (outcome,
--     void_detail), value_bets_paper (fechamento/resultado), bank_bets (resultado),
--     shadow_forecasts (liquidação), predictions (resultado), arena_picks (resultado) e
--     cito_webhook_events (processing_status/linked_match_id/error_code, cito-webhook.server.ts):
--     essas 7 mantêm UPDATE;
--   * arena_coin_grants só é escrita por admin_grant_coins() (SECURITY DEFINER, dono postgres);
--     nenhuma outra função SECURITY DEFINER faz UPDATE/DELETE nessas tabelas;
--   * arena_picks: placeArenaPick insere com o service role (arena-picks.functions.ts); nenhum
--     caminho do navegador insere, atualiza ou apaga. O INSERT do `authenticated` e a política
--     "Own arena picks insert" saem. As políticas de escrita "Admins insert/update/delete" de
--     predictions (0000) estavam mortas (o `authenticated` não tem o privilégio) e saem também.
-- Lista = 0113 (teste: src/lib/auditor-v1-migrations.test.ts). Conferência pós-aplicação:
-- scripts/db-guards/verify-append-only-grants.sql (0 linhas = ok).

DO $$
DECLARE
  t text;
BEGIN
  -- 1. Sem DELETE para ninguém; `authenticated` só lê (RLS); `anon` sem nenhum privilégio.
  FOREACH t IN ARRAY ARRAY[
    'pregame_opinions', 'value_bets_paper', 'bank_bets', 'shadow_forecasts', 'predictions',
    'ledger_digests', 'ledger_outcome_digests', 'ledger_digests_v2',
    'market_kickoff_snapshots', 'polymarket_odds_ticks', 'arena_picks', 'arena_coin_grants',
    'fixture_schedule_changes',
    'cito_webhook_events', 'cito_series_vetoes', 'cito_map_player_stats', 'cito_odds_observations']
  LOOP
    IF to_regclass('public.' || t) IS NULL THEN
      RAISE NOTICE 'append-only table % not found, skipped', t;
      CONTINUE;
    END IF;
    EXECUTE format('REVOKE DELETE ON public.%I FROM service_role, authenticated, anon', t);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.%I FROM authenticated', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
  END LOOP;

  -- 2. Sem UPDATE para o service_role nas tabelas sem coluna fill-once.
  FOREACH t IN ARRAY ARRAY[
    'ledger_digests', 'ledger_outcome_digests', 'ledger_digests_v2',
    'market_kickoff_snapshots', 'polymarket_odds_ticks', 'arena_coin_grants',
    'fixture_schedule_changes',
    'cito_series_vetoes', 'cito_map_player_stats', 'cito_odds_observations']
  LOOP
    IF to_regclass('public.' || t) IS NULL THEN
      RAISE NOTICE 'append-only table % not found, skipped', t;
      CONTINUE;
    END IF;
    EXECUTE format('REVOKE UPDATE ON public.%I FROM service_role', t);
  END LOOP;
END $$;

-- 3. Políticas de escrita sem uso.
DROP POLICY IF EXISTS "Own arena picks insert" ON public.arena_picks;
DROP POLICY IF EXISTS "Admins insert" ON public.predictions;
DROP POLICY IF EXISTS "Admins update" ON public.predictions;
DROP POLICY IF EXISTS "Admins delete" ON public.predictions;

NOTIFY pgrst, 'reload schema';
