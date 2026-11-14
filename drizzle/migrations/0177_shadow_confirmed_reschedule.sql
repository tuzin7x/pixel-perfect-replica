-- Confirmed reschedules are forecastable by every shadow model (owner audit F07/Z0, 2026-11-14).
-- PandaScore marks a fixture `postponed` when it publishes a time different from the original; whole
-- tier-S events (BLAST Rivals Fall 2026, 11-13/11) arrive that way and stay `postponed` until they go
-- live, so 10 of 10 tier-S fixtures since 11/11 had no Elo, no champion shadow, no ensemble and no ML
-- forecast and every one was recorded as an exploratory abstention (diário, 2026-11-14).
-- guard_shadow_forecast, INSERT (the only part that changes): a `postponed` fixture with a known time is
-- accepted for EVERY model when its row was rechecked by id within 30 minutes (the same rule as the
-- Painel's `scheduleState` "rescheduled"); the market reference keeps its wider 0173 rule. An unannounced
-- delay (no time) or a stale recheck is still refused. Everything else is copied unchanged from 0173.
-- Additive (CREATE OR REPLACE); rollback = re-apply 0173.

CREATE OR REPLACE FUNCTION public.guard_shadow_forecast()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE
  m record;
  same_teams boolean;
  same_kick boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'shadow_forecast_immutable' USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'INSERT' THEN
    SELECT id, status, scheduled_at, fetched_at, format::text AS format, team1_id, team2_id
      INTO m FROM public.matches WHERE id = NEW.match_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'shadow_match_unknown' USING ERRCODE = 'check_violation';
    END IF;
    -- `upcoming`; or `postponed` with a known time when the row is a market reference (0173), or
    -- when the reschedule is CONFIRMED: the fixture was rechecked by id within the last 30 minutes
    -- (engine/reschedule.ts `confirmedReschedule`, RESCHEDULE_EVIDENCE_FRESH_MS; audit F07/Z0).
    IF m.scheduled_at IS NULL OR NOT (m.status = 'upcoming' OR
         (m.status = 'postponed' AND (NEW.model_version LIKE 'market-correction%' OR
            (m.fetched_at IS NOT NULL AND m.fetched_at <= now() + interval '1 minute'
             AND m.fetched_at >= now() - interval '30 minutes')))) THEN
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

  SELECT status, scheduled_at, team1_id, team2_id, winner_team_id
    INTO m FROM public.matches WHERE id = OLD.match_id;
  same_teams := m.team1_id IS NOT NULL AND m.team2_id IS NOT NULL AND (
    (m.team1_id = OLD.team1_id AND m.team2_id = OLD.team2_id) OR
    (m.team1_id = OLD.team2_id AND m.team2_id = OLD.team1_id));
  same_kick := m.scheduled_at IS NOT NULL AND (m.scheduled_at = OLD.scheduled_at OR (
    OLD.created_at < OLD.scheduled_at AND OLD.created_at < m.scheduled_at AND
    abs(extract(epoch FROM (m.scheduled_at - OLD.scheduled_at))) <= 6 * 3600));

  IF NEW.outcome = 'void' THEN
    IF NEW.settle_reason IS NULL OR btrim(NEW.settle_reason) = '' THEN
      RAISE EXCEPTION 'shadow_void_without_reason' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT (OLD.created_at >= OLD.scheduled_at OR m.status = 'cancelled' OR
            (m.team1_id IS NOT NULL AND m.team2_id IS NOT NULL AND
             (NOT same_teams OR (m.status = 'finished' AND NOT same_kick)))) THEN
      RAISE EXCEPTION 'shadow_void_not_allowed' USING ERRCODE = 'check_violation';
    END IF;
    NEW.winner_team_id := NULL;
    NEW.team1_won := NULL;
  ELSE
    IF NEW.winner_team_id IS NULL
       OR NEW.winner_team_id NOT IN (OLD.team1_id, OLD.team2_id)
       OR NEW.team1_won IS DISTINCT FROM (NEW.winner_team_id = OLD.team1_id) THEN
      RAISE EXCEPTION 'shadow_outcome_mismatch' USING ERRCODE = 'check_violation';
    END IF;
    IF m.status IS DISTINCT FROM 'finished' OR m.winner_team_id IS NULL
       OR NEW.winner_team_id IS DISTINCT FROM m.winner_team_id
       OR NOT same_teams OR NOT same_kick OR NOT (OLD.created_at < OLD.scheduled_at) THEN
      RAISE EXCEPTION 'shadow_result_not_official' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  NEW.settled_at := now();
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.guard_shadow_forecast() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
