-- ML platform (Etapa ML-1): model registry + run log. Training runs in
-- GitHub Actions (Python), authenticated to the app by GitHub OIDC; the app
-- (service role) is the only writer. Prospective forecasts go to the existing
-- append-only public.shadow_forecasts (trigger rejects post-kickoff rows).
-- Admin-only reads (internal plumbing). Applied 2026-11-05.

CREATE TABLE IF NOT EXISTS public.ml_model_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version text NOT NULL UNIQUE,
  family text NOT NULL,
  status text NOT NULL DEFAULT 'challenger',
  created_at timestamptz NOT NULL DEFAULT now(),
  trained_at timestamptz NOT NULL,
  code_sha text NOT NULL,
  data_hash text NOT NULL,
  data_cutoff_at timestamptz NOT NULL,
  feature_names jsonb NOT NULL DEFAULT '[]'::jsonb,
  params jsonb NOT NULL DEFAULT '{}'::jsonb,
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  report jsonb NOT NULL DEFAULT '{}'::jsonb,
  artifact jsonb,
  status_changed_at timestamptz NOT NULL DEFAULT now(),
  status_reason text,
  CONSTRAINT ml_versions_status CHECK (status IN ('challenger','champion','retired','rejected')),
  CONSTRAINT ml_versions_version_fmt CHECK (version ~ '^[a-z0-9][a-z0-9._/-]{2,80}$'),
  CONSTRAINT ml_versions_sha CHECK (code_sha ~ '^[0-9a-f]{7,40}$')
);
CREATE UNIQUE INDEX IF NOT EXISTS ml_one_champion ON public.ml_model_versions ((status)) WHERE status = 'champion';

CREATE TABLE IF NOT EXISTS public.ml_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL,
  status text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  code_sha text,
  github_run_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_message text,
  CONSTRAINT ml_runs_kind CHECK (kind IN ('dataset','train','predict','evaluate','promote','rollback')),
  CONSTRAINT ml_runs_status CHECK (status IN ('running','success','partial','error','skipped'))
);
CREATE INDEX IF NOT EXISTS ml_runs_recent ON public.ml_runs (started_at DESC);

REVOKE ALL ON public.ml_model_versions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.ml_runs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ml_model_versions, public.ml_runs TO authenticated;
GRANT ALL ON public.ml_model_versions, public.ml_runs TO service_role;
ALTER TABLE public.ml_model_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ml_runs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read ml versions" ON public.ml_model_versions;
CREATE POLICY "Admins read ml versions" ON public.ml_model_versions FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
DROP POLICY IF EXISTS "Admins read ml runs" ON public.ml_runs;
CREATE POLICY "Admins read ml runs" ON public.ml_runs FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- Registry rows are immutable except status transitions (with reason/time).
CREATE OR REPLACE FUNCTION public.guard_ml_model_version()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'ml_version_undeletable' USING ERRCODE = 'check_violation'; END IF;
  IF (to_jsonb(NEW) - 'status' - 'status_changed_at' - 'status_reason') IS DISTINCT FROM
     (to_jsonb(OLD) - 'status' - 'status_changed_at' - 'status_reason') THEN
    RAISE EXCEPTION 'ml_version_immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN NEW.status_changed_at := now(); END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS ml_model_versions_guard ON public.ml_model_versions;
CREATE TRIGGER ml_model_versions_guard BEFORE UPDATE OR DELETE ON public.ml_model_versions
  FOR EACH ROW EXECUTE FUNCTION public.guard_ml_model_version();
