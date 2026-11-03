-- Etapa 11: prospective shadow forecasts (champion Elo vs challenger V5).
-- Append-only research ledger. Server code (service role) inserts BEFORE
-- kickoff; the trigger stamps the server clock, copies the fixture snapshot
-- from matches and rejects late or inconsistent rows. Outcome is fill-once.
CREATE TABLE public.shadow_forecasts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id),
  model_version text NOT NULL,
  model_role text NOT NULL,
  team1_id uuid NOT NULL REFERENCES public.teams(id),
  team2_id uuid NOT NULL REFERENCES public.teams(id),
  format text NOT NULL,
  scheduled_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  data_cutoff_at timestamptz NOT NULL,
  team1_prob numeric NOT NULL,
  chosen_team_id uuid REFERENCES public.teams(id),
  feature_hash text NOT NULL,
  coverage jsonb NOT NULL DEFAULT '{}'::jsonb,
  inputs jsonb NOT NULL DEFAULT '{}'::jsonb,
  outcome text NOT NULL DEFAULT 'pending',
  team1_won boolean,
  winner_team_id uuid REFERENCES public.teams(id),
  settled_at timestamptz,
  settle_reason text,
  CONSTRAINT shadow_forecasts_role_known CHECK (model_role IN ('champion','challenger')),
  CONSTRAINT shadow_forecasts_format_known CHECK (format IN ('BO1','BO3','BO5')),
  CONSTRAINT shadow_forecasts_prob_range CHECK (team1_prob >= 0 AND team1_prob <= 1),
  CONSTRAINT shadow_forecasts_outcome_known CHECK (outcome IN ('pending','settled','void')),
  CONSTRAINT shadow_forecasts_hash_format CHECK (feature_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT shadow_forecasts_one_per_version UNIQUE (match_id, model_version)
);
CREATE INDEX shadow_forecasts_pending ON public.shadow_forecasts (scheduled_at, id) WHERE outcome = 'pending';
CREATE INDEX shadow_forecasts_created ON public.shadow_forecasts (created_at DESC);

REVOKE ALL ON public.shadow_forecasts FROM anon, authenticated;
GRANT SELECT ON public.shadow_forecasts TO authenticated;
GRANT ALL ON public.shadow_forecasts TO service_role;

ALTER TABLE public.shadow_forecasts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins read shadow forecasts" ON public.shadow_forecasts
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

CREATE OR REPLACE FUNCTION public.guard_shadow_forecast()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  m record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'shadow_forecast_immutable' USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'INSERT' THEN
    SELECT id, status, scheduled_at, format::text AS format, team1_id, team2_id
      INTO m FROM public.matches WHERE id = NEW.match_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'shadow_match_unknown' USING ERRCODE = 'check_violation';
    END IF;
    IF m.status <> 'upcoming' OR m.scheduled_at IS NULL THEN
      RAISE EXCEPTION 'shadow_match_not_upcoming' USING ERRCODE = 'check_violation';
    END IF;
    -- Strictly before the official kickoff, by the server clock.
    IF m.scheduled_at <= now() THEN
      RAISE EXCEPTION 'shadow_after_kickoff' USING ERRCODE = 'check_violation';
    END IF;
    IF m.team1_id IS NULL OR m.team2_id IS NULL OR m.team1_id = m.team2_id
       OR NEW.team1_id IS DISTINCT FROM m.team1_id OR NEW.team2_id IS DISTINCT FROM m.team2_id THEN
      RAISE EXCEPTION 'shadow_teams_mismatch' USING ERRCODE = 'check_violation';
    END IF;
    IF m.format IS NULL OR NEW.format IS DISTINCT FROM m.format THEN
      RAISE EXCEPTION 'shadow_format_mismatch' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.scheduled_at IS DISTINCT FROM m.scheduled_at THEN
      RAISE EXCEPTION 'shadow_kickoff_mismatch' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.data_cutoff_at > now() THEN
      RAISE EXCEPTION 'shadow_cutoff_in_future' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.chosen_team_id IS NOT NULL AND NEW.chosen_team_id NOT IN (m.team1_id, m.team2_id) THEN
      RAISE EXCEPTION 'shadow_side_not_in_match' USING ERRCODE = 'check_violation';
    END IF;
    NEW.id := gen_random_uuid();
    NEW.created_at := now();
    NEW.outcome := 'pending';
    NEW.team1_won := NULL;
    NEW.winner_team_id := NULL;
    NEW.settled_at := NULL;
    NEW.settle_reason := NULL;
    RETURN NEW;
  END IF;

  -- UPDATE: fill-once outcome; the forecast itself is frozen.
  IF (to_jsonb(NEW) - 'outcome' - 'team1_won' - 'winner_team_id' - 'settled_at' - 'settle_reason') IS DISTINCT FROM
     (to_jsonb(OLD) - 'outcome' - 'team1_won' - 'winner_team_id' - 'settled_at' - 'settle_reason') THEN
    RAISE EXCEPTION 'shadow_forecast_immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.outcome <> 'pending' THEN
    RAISE EXCEPTION 'shadow_forecast_already_settled' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.outcome = 'pending' THEN
    RAISE EXCEPTION 'shadow_settle_requires_outcome' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.outcome = 'settled' AND (NEW.winner_team_id IS NULL
     OR NEW.winner_team_id NOT IN (OLD.team1_id, OLD.team2_id)
     OR NEW.team1_won IS DISTINCT FROM (NEW.winner_team_id = OLD.team1_id)) THEN
    RAISE EXCEPTION 'shadow_outcome_mismatch' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.outcome = 'void' THEN NEW.winner_team_id := NULL; NEW.team1_won := NULL; END IF;
  NEW.settled_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER shadow_forecasts_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.shadow_forecasts
  FOR EACH ROW EXECUTE FUNCTION public.guard_shadow_forecast();
