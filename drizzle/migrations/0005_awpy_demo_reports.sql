-- Offline Awpy summaries linked to verified completed fixtures.
-- Does NOT backfill historical picks, modify probabilities or import demo binaries.
CREATE TABLE IF NOT EXISTS public.awpy_demo_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE RESTRICT,
  demo_sha256 text NOT NULL UNIQUE CHECK (demo_sha256 ~ '^[0-9a-f]{64}$'),
  map_name text NOT NULL CHECK (map_name ~ '^de_[a-z0-9_]{2,40}$'),
  round_count integer NOT NULL CHECK (round_count BETWEEN 0 AND 100),
  kill_count integer NOT NULL CHECK (kill_count BETWEEN 0 AND 1000),
  player_stats jsonb NOT NULL,
  source text NOT NULL DEFAULT 'awpy_local_demo' CHECK (source='awpy_local_demo'),
  parsed_at timestamptz NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  uploaded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS awpy_demo_reports_match_idx
  ON public.awpy_demo_reports(match_id, imported_at DESC);
ALTER TABLE public.awpy_demo_reports ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.awpy_demo_reports TO authenticated;
GRANT ALL ON public.awpy_demo_reports TO service_role;
DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public'
    AND tablename='awpy_demo_reports' AND policyname='Authenticated read demo reports')
  THEN
    CREATE POLICY "Authenticated read demo reports"
      ON public.awpy_demo_reports FOR SELECT TO authenticated USING(true);
  END IF;
END $$;
CREATE OR REPLACE FUNCTION public.protect_awpy_demo_report()
RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  RAISE EXCEPTION 'Relatórios de demo importados são imutáveis.';
END $$;
DROP TRIGGER IF EXISTS awpy_demo_reports_protect ON public.awpy_demo_reports;
CREATE TRIGGER awpy_demo_reports_protect BEFORE UPDATE OR DELETE
  ON public.awpy_demo_reports FOR EACH ROW EXECUTE FUNCTION public.protect_awpy_demo_report();
