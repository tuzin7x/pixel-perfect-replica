-- Auditor review 2026-11-09 (round 2): every append-only ledger blocks UPDATE /
-- DELETE row by row, but TRUNCATE fires no row trigger and service_role (and,
-- by default privileges, other roles) still held TRUNCATE. One statement could
-- erase a ledger without touching any row guard.
--   1. REVOKE TRUNCATE from service_role, authenticated and anon on every
--      append-only table;
--   2. a BEFORE TRUNCATE statement trigger on each one that always raises (it
--      also fires for TRUNCATE ... CASCADE from a parent table such as matches).
-- No application code truncates any of these tables. An owner who really needs
-- to reset one must first drop this trigger in a reviewed migration.
CREATE OR REPLACE FUNCTION public.reject_append_only_truncate() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  RAISE EXCEPTION 'append_only_truncate_forbidden: %', TG_TABLE_NAME USING ERRCODE = 'check_violation';
END $$;
REVOKE EXECUTE ON FUNCTION public.reject_append_only_truncate() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  t text;
BEGIN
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
    EXECUTE format('REVOKE TRUNCATE ON public.%I FROM service_role, authenticated, anon', t);
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', t || '_no_truncate', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.reject_append_only_truncate()',
                   t || '_no_truncate', t);
  END LOOP;
END $$;

-- The v2 seal table (0112) is written only by INSERT.
REVOKE UPDATE, DELETE ON public.ledger_digests_v2 FROM service_role;

NOTIFY pgrst, 'reload schema';
