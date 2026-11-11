-- Owner decision 2026-11-11 (pre-registered in docs/agents/diario-decisoes.md): the market
-- reference shadow (`market-correction-*`, the market's own price at recording time, beta = 0,
-- never promoted, never a vote) is also recorded for a fixture the provider marks `postponed`
-- with a known time (a same-day delay). Coverage of that shadow was 33 of 37 fixtures with a
-- market in 24 h; the 4 missing ones had tradeable ticks and were `postponed` during the window.
--
-- guard_shadow_forecast, INSERT (the only part that changes): the fixture must be `upcoming`,
-- or `postponed` when the row is a market reference. Every other model version is still refused
-- on a postponed fixture. Everything else is copied unchanged from 0110: unknown fixture, strictly
-- before the kickoff by the server clock, teams, format, kickoff, cutoff, side, server stamps,
-- frozen forecast, fill-once outcome, void and settle rules.
-- Mirror of shadowEligible / marketCorrectionDraft (src/lib/engine); change together.
-- No row is written here.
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
    SELECT id, status, scheduled_at, format::text AS format, team1_id, team2_id
      INTO m FROM public.matches WHERE id = NEW.match_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'shadow_match_unknown' USING ERRCODE = 'check_violation';
    END IF;
    -- `upcoming`; or `postponed` with a known time, ONLY for the market reference shadow
    -- (shadowEligible(..., allowPostponed) in engine/shadow-forecast.ts).
    IF m.scheduled_at IS NULL OR NOT (m.status = 'upcoming' OR
         (m.status = 'postponed' AND NEW.model_version LIKE 'market-correction%')) THEN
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
