CREATE TABLE public.pregame_opinions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL UNIQUE REFERENCES public.matches(id),
  team1_id uuid NOT NULL REFERENCES public.teams(id),
  team2_id uuid NOT NULL REFERENCES public.teams(id),
  picked_team_id uuid REFERENCES public.teams(id),
  kind text NOT NULL,
  basis text,
  evidence_level integer NOT NULL DEFAULT 0 CHECK (evidence_level BETWEEN 0 AND 3),
  summary text NOT NULL,
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  inputs jsonb NOT NULL DEFAULT '{}'::jsonb,
  analysis_version text NOT NULL,
  scheduled_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  reference_odds numeric CHECK (reference_odds IS NULL OR reference_odds > 1),
  reference_odds_source text,
  reference_odds_captured_at timestamptz,
  outcome text NOT NULL DEFAULT 'pending' CHECK (outcome IN ('pending','won','lost','void','abstained')),
  settled_at timestamptz,
  winner_team_id uuid REFERENCES public.teams(id),
  CHECK (team1_id <> team2_id),
  CHECK (picked_team_id IS NULL OR picked_team_id IN (team1_id, team2_id))
);
CREATE INDEX pregame_opinions_recorded_idx ON public.pregame_opinions (recorded_at DESC);
CREATE INDEX pregame_opinions_outcome_idx ON public.pregame_opinions (outcome);

GRANT SELECT ON public.pregame_opinions TO authenticated;
GRANT ALL ON public.pregame_opinions TO service_role;
ALTER TABLE public.pregame_opinions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signed-in users read pregame opinions" ON public.pregame_opinions
  FOR SELECT TO authenticated USING (true);

-- Recorded strictly before kickoff, server clock; immutable except outcome fill-once.
CREATE OR REPLACE FUNCTION public.guard_pregame_opinion()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Palpites registrados não podem ser apagados.'; END IF;
  IF TG_OP='INSERT' THEN
    NEW.recorded_at := now();
    IF NEW.scheduled_at <= now() THEN
      RAISE EXCEPTION 'Palpite só pode ser registrado antes do início.';
    END IF;
    IF NEW.picked_team_id IS NULL THEN NEW.outcome := 'abstained'; ELSE NEW.outcome := 'pending'; END IF;
    NEW.settled_at := NULL; NEW.winner_team_id := NULL;
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW)-'outcome'-'settled_at'-'winner_team_id') IS DISTINCT FROM
     (to_jsonb(OLD)-'outcome'-'settled_at'-'winner_team_id') THEN
    RAISE EXCEPTION 'Palpite registrado é imutável.';
  END IF;
  IF OLD.outcome <> 'pending' THEN RAISE EXCEPTION 'Resultado do palpite já liquidado.'; END IF;
  IF NEW.outcome IN ('won','lost') AND (NEW.winner_team_id IS NULL OR
     (NEW.outcome='won') IS DISTINCT FROM (NEW.winner_team_id=NEW.picked_team_id)) THEN
    RAISE EXCEPTION 'Resultado não corresponde ao palpite.';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pregame_opinions_guard BEFORE INSERT OR UPDATE OR DELETE ON public.pregame_opinions
  FOR EACH ROW EXECUTE FUNCTION public.guard_pregame_opinion();

REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM anon;