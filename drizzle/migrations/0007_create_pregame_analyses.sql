CREATE TABLE public.pregame_analyses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id),
  analysis_version text NOT NULL,
  computed_at timestamptz NOT NULL DEFAULT now(),
  scheduled_at timestamptz NOT NULL,
  picked_team_id uuid REFERENCES public.teams(id),
  kind text NOT NULL,
  evidence_level integer NOT NULL CHECK (evidence_level BETWEEN 0 AND 3),
  coverage_pct integer NOT NULL CHECK (coverage_pct BETWEEN 0 AND 100),
  coverage jsonb NOT NULL DEFAULT '{}'::jsonb,
  summary text NOT NULL,
  UNIQUE (match_id, analysis_version)
);
CREATE INDEX pregame_analyses_computed_idx ON public.pregame_analyses (computed_at DESC);
GRANT SELECT ON public.pregame_analyses TO authenticated;
GRANT ALL ON public.pregame_analyses TO service_role;
ALTER TABLE public.pregame_analyses ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signed-in users read pregame analyses" ON public.pregame_analyses
  FOR SELECT TO authenticated USING (true);
COMMENT ON TABLE public.pregame_analyses IS 'Versioned analysis snapshots (nova análise). Not the registered pre-game pick; see pregame_opinions.';

CREATE OR REPLACE FUNCTION public.guard_pregame_analysis()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'Snapshots de análise são imutáveis.'; END IF;
  NEW.computed_at := now();
  IF NEW.scheduled_at <= now() THEN RAISE EXCEPTION 'Análise só antes do início.'; END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_pregame_analysis() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER pregame_analyses_guard BEFORE INSERT OR UPDATE OR DELETE ON public.pregame_analyses
  FOR EACH ROW EXECUTE FUNCTION public.guard_pregame_analysis();