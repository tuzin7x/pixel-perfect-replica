-- Etapa 9B.1: Prediction Arena ledger of VIRTUAL pre-game picks.
-- Append-only, owner-private. Every server-controlled field (snapshot,
-- timestamp, odds, outcome) is set by the trigger; users can only choose the
-- fixture, the side, the virtual stake and an idempotency key.
CREATE TABLE public.arena_picks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  match_id uuid NOT NULL REFERENCES public.matches(id),
  picked_team_id uuid NOT NULL REFERENCES public.teams(id),
  team1_id uuid NOT NULL REFERENCES public.teams(id),
  team2_id uuid NOT NULL REFERENCES public.teams(id),
  tournament_id uuid REFERENCES public.tournaments(id),
  format text NOT NULL,
  scheduled_at timestamptz NOT NULL,
  stake_units integer NOT NULL,
  idempotency_key text NOT NULL,
  odds_status text NOT NULL DEFAULT 'sem_odds',
  odds_decimal numeric,
  odds_source text,
  odds_captured_at timestamptz,
  rules_version text NOT NULL DEFAULT 'arena-ledger-v1',
  created_at timestamptz NOT NULL DEFAULT now(),
  outcome text NOT NULL DEFAULT 'pending',
  settled_at timestamptz,
  winner_team_id uuid REFERENCES public.teams(id),
  settle_reason text,
  CONSTRAINT arena_picks_stake_range CHECK (stake_units BETWEEN 1 AND 5),
  CONSTRAINT arena_picks_key_format CHECK (idempotency_key ~ '^[A-Za-z0-9-]{16,64}$'),
  CONSTRAINT arena_picks_format_known CHECK (format IN ('BO1','BO3','BO5')),
  CONSTRAINT arena_picks_outcome_known CHECK (outcome IN ('pending','won','lost','void')),
  CONSTRAINT arena_picks_odds_status_known CHECK (odds_status IN ('sem_odds')),
  CONSTRAINT arena_picks_one_per_match UNIQUE (user_id, match_id),
  CONSTRAINT arena_picks_idempotency UNIQUE (user_id, idempotency_key)
);
CREATE INDEX arena_picks_user_created ON public.arena_picks (user_id, created_at DESC);
CREATE INDEX arena_picks_pending ON public.arena_picks (scheduled_at, id) WHERE outcome = 'pending';

-- Users may only read and append their own rows. No UPDATE/DELETE grant:
-- outcome columns are written exclusively by server-side settlement.
GRANT SELECT, INSERT ON public.arena_picks TO authenticated;
GRANT ALL ON public.arena_picks TO service_role;

ALTER TABLE public.arena_picks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Own arena picks select" ON public.arena_picks
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Own arena picks insert" ON public.arena_picks
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.guard_arena_pick()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  m record;
  recent integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Only the account-deletion cascade (a nested RI trigger) may remove rows.
    IF pg_trigger_depth() <= 1 THEN
      RAISE EXCEPTION 'arena_pick_immutable' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    SELECT id, status, scheduled_at, format::text AS format, team1_id, team2_id, tournament_id
      INTO m FROM public.matches WHERE id = NEW.match_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'arena_match_unknown' USING ERRCODE = 'check_violation';
    END IF;
    IF m.status <> 'upcoming' OR m.scheduled_at IS NULL THEN
      RAISE EXCEPTION 'arena_match_closed' USING ERRCODE = 'check_violation';
    END IF;
    -- Cutoff: 5 minutes before the official kickoff, by the server clock.
    IF m.scheduled_at <= now() + interval '5 minutes' THEN
      RAISE EXCEPTION 'arena_cutoff_passed' USING ERRCODE = 'check_violation';
    END IF;
    IF m.team1_id IS NULL OR m.team2_id IS NULL OR m.team1_id = m.team2_id THEN
      RAISE EXCEPTION 'arena_match_teams_unknown' USING ERRCODE = 'check_violation';
    END IF;
    IF m.format IS NULL OR m.format NOT IN ('BO1','BO3','BO5') THEN
      RAISE EXCEPTION 'arena_match_format_unknown' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.picked_team_id IS DISTINCT FROM m.team1_id AND NEW.picked_team_id IS DISTINCT FROM m.team2_id THEN
      RAISE EXCEPTION 'arena_team_not_in_match' USING ERRCODE = 'check_violation';
    END IF;
    SELECT count(*) INTO recent FROM public.arena_picks
      WHERE user_id = NEW.user_id AND created_at > now() - interval '24 hours';
    IF recent >= 60 THEN
      RAISE EXCEPTION 'arena_daily_limit' USING ERRCODE = 'check_violation';
    END IF;
    -- Server-controlled snapshot; client-supplied values are discarded.
    NEW.id := gen_random_uuid();
    NEW.team1_id := m.team1_id;
    NEW.team2_id := m.team2_id;
    NEW.tournament_id := m.tournament_id;
    NEW.format := m.format;
    NEW.scheduled_at := m.scheduled_at;
    NEW.created_at := now();
    NEW.rules_version := 'arena-ledger-v1';
    -- v1: no licensed odds source is approved, so every pick is "sem odds".
    NEW.odds_status := 'sem_odds';
    NEW.odds_decimal := NULL;
    NEW.odds_source := NULL;
    NEW.odds_captured_at := NULL;
    NEW.outcome := 'pending';
    NEW.settled_at := NULL;
    NEW.winner_team_id := NULL;
    NEW.settle_reason := NULL;
    RETURN NEW;
  END IF;

  -- UPDATE (service role only): fill-once outcome, everything else frozen.
  IF (to_jsonb(NEW) - 'outcome' - 'settled_at' - 'winner_team_id' - 'settle_reason') IS DISTINCT FROM
     (to_jsonb(OLD) - 'outcome' - 'settled_at' - 'winner_team_id' - 'settle_reason') THEN
    RAISE EXCEPTION 'arena_pick_immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.outcome <> 'pending' THEN
    RAISE EXCEPTION 'arena_pick_already_settled' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.outcome = 'pending' THEN
    RAISE EXCEPTION 'arena_pick_settle_requires_outcome' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.outcome IN ('won','lost') AND (NEW.winner_team_id IS NULL
     OR NEW.winner_team_id NOT IN (OLD.team1_id, OLD.team2_id)
     OR (NEW.outcome = 'won') IS DISTINCT FROM (NEW.winner_team_id = OLD.picked_team_id)) THEN
    RAISE EXCEPTION 'arena_pick_outcome_mismatch' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.outcome = 'void' THEN NEW.winner_team_id := NULL; END IF;
  NEW.settled_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER arena_picks_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.arena_picks
  FOR EACH ROW EXECUTE FUNCTION public.guard_arena_pick();