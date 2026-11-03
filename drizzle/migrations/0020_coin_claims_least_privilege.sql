-- Security hardening: user may READ only their own daily claims through RLS.
-- The sole writer is claim_daily_coins() (SECURITY DEFINER, verified as owned
-- by postgres). Earlier default privileges had also granted authenticated
-- INSERT/UPDATE/DELETE although RLS had no write policy. Revoke needless
-- privileges for defense in depth; preserve read and service-role access.
REVOKE ALL ON TABLE public.arena_coin_claims FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.arena_coin_claims TO authenticated;
GRANT ALL ON TABLE public.arena_coin_claims TO service_role;
