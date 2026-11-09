-- Performance review 2026-11-09 (round 3): the Workers Cache API never hit on the
-- Lovable host, so getPregameInsights (8-17 s for 60 ids) recomputed every time.
-- Per-fixture dossier cache shared by every isolate: written and read ONLY by the
-- server with the service role after the caller is authenticated. Safe because the
-- dossier is identical for every viewer (AGENTS.md, pregame dossiers rule).
CREATE TABLE IF NOT EXISTS public.pregame_insight_cache (
  match_id uuid PRIMARY KEY REFERENCES public.matches(id) ON DELETE CASCADE,
  payload jsonb NOT NULL,
  computed_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.pregame_insight_cache FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pregame_insight_cache TO service_role;
ALTER TABLE public.pregame_insight_cache ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read insight cache" ON public.pregame_insight_cache;
CREATE POLICY "Admins read insight cache" ON public.pregame_insight_cache FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- Same review: `data_sync_logs WHERE job_type = $1 ORDER BY started_at DESC` was a
-- sequential scan (446-1537 ms, ~840 calls).
CREATE INDEX IF NOT EXISTS data_sync_logs_job_started ON public.data_sync_logs (job_type, started_at DESC);
