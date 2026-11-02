-- Audit-grade external identity links. NO fuzzy or automatic professional roster matching.
CREATE TABLE IF NOT EXISTS public.ai_verified_identity_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id text NOT NULL CHECK (source_id IN ('faceit','awpy')),
  entity_type text NOT NULL CHECK (entity_type IN ('team','player')),
  external_id text NOT NULL,
  entity_id uuid NOT NULL,
  evidence_url text NOT NULL,
  verified_at timestamptz NOT NULL DEFAULT now(),
  verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  UNIQUE(source_id,entity_type,external_id)
);
CREATE INDEX IF NOT EXISTS ai_verified_identity_local_idx
  ON public.ai_verified_identity_links(entity_type,entity_id);
ALTER TABLE public.ai_verified_identity_links ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.ai_verified_identity_links TO service_role;
-- Admin-only writes through server-side service role. No client grants.
CREATE TABLE IF NOT EXISTS public.ai_team_feature_observations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
  source_id text NOT NULL CHECK (source_id IN ('faceit','awpy')),
  identity_link_id uuid NOT NULL REFERENCES public.ai_verified_identity_links(id) ON DELETE RESTRICT,
  metric text NOT NULL CHECK(metric IN ('win_rate','adr')),
  value numeric NOT NULL CHECK (value>=0 AND value<=1000),
  sample_size integer NOT NULL CHECK(sample_size>=3),
  observed_at timestamptz NOT NULL,
  available_at timestamptz NOT NULL DEFAULT now(),
  source_event_id text NOT NULL,
  captured_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  UNIQUE(source_id,source_event_id,team_id,metric),
  CHECK (observed_at<=available_at)
);
CREATE INDEX IF NOT EXISTS ai_feature_team_time_idx
  ON public.ai_team_feature_observations(team_id,available_at DESC);
ALTER TABLE public.ai_team_feature_observations ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.ai_team_feature_observations TO service_role;
CREATE OR REPLACE FUNCTION public.guard_ai_evidence()
RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN RAISE EXCEPTION 'Vínculos e amostras históricas não podem ser reescritos.'; END; $$;
DROP TRIGGER IF EXISTS ai_identity_immutable ON public.ai_verified_identity_links;
CREATE TRIGGER ai_identity_immutable BEFORE UPDATE OR DELETE ON public.ai_verified_identity_links
  FOR EACH ROW EXECUTE FUNCTION public.guard_ai_evidence();
DROP TRIGGER IF EXISTS ai_features_immutable ON public.ai_team_feature_observations;
CREATE TRIGGER ai_features_immutable BEFORE UPDATE OR DELETE ON public.ai_team_feature_observations
  FOR EACH ROW EXECUTE FUNCTION public.guard_ai_evidence();
