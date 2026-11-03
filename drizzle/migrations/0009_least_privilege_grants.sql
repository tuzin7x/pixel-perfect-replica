-- Least privilege. The app reads as signed-in users and writes only through
-- the backend service role, except profile edits and personal odds rows.
-- RLS policies are unchanged except pregame_analyses (admin instrumentation).

-- 1) Visitors (anon) never read app tables directly: no anon policy exists.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;

-- 2) Signed-in users: read only (RLS still filters), no generic writes.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON ALL TABLES IN SCHEMA public FROM authenticated;
GRANT UPDATE ON public.profiles TO authenticated;
GRANT INSERT, DELETE ON public.odds_comparisons TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;

-- 3) Demo reports: hide the uploader account id from regular users.
REVOKE SELECT ON public.awpy_demo_reports FROM authenticated;
GRANT SELECT (id, match_id, demo_sha256, map_name, round_count, kill_count,
  player_stats, source, parsed_at, imported_at) ON public.awpy_demo_reports TO authenticated;

-- 4) Versioned coverage snapshots are admin instrumentation only.
DROP POLICY IF EXISTS "Signed-in users read pregame analyses" ON public.pregame_analyses;
CREATE POLICY "Admins read pregame analyses" ON public.pregame_analyses
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- 5) Functions: trigger helpers are not callable by clients.
REVOKE EXECUTE ON FUNCTION public.derive_match_winner() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.protect_awpy_demo_report() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.protect_bot_picks() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.protect_catalog_signals() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.protect_prediction() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.reject_enrichment_changes() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.verify_awpy_attestation() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.verify_faceit_snapshot_identity() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.verify_pandascore_roster_observation() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.set_updated_at() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.bot_winrate_metrics(timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_updated_at() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bot_winrate_metrics(timestamptz) TO authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;