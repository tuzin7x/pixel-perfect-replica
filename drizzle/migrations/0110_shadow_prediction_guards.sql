-- Auditor review 2026-11-09 (round 2): the shadow and prediction ledgers still
-- trusted the outcome sent by the application. Same pattern as 0050
-- (guard_pregame_opinion): the guard reads the fixture from `matches` itself.
--
-- guard_shadow_forecast (UPDATE, fill-once outcome; INSERT/DELETE unchanged):
--   * settled only when the fixture is finished, its derived winner_team_id
--     (matches_derive_winner) equals the one written, the team pair is the
--     recorded one (either orientation, like pickSettlementDecision), the
--     kickoff is the recorded one or an accepted drift (kickoffDriftAccepted:
--     recorded before BOTH starts and |moved| <= 6h) and the forecast was
--     recorded before its planned kickoff;
--   * void only with a reason (settle_reason not blank) and only in the cases
--     shadowSettlementDecision voids: recorded at/after the planned kickoff,
--     fixture cancelled, known teams that are not the recorded pair, or
--     finished with a kickoff moved beyond the drift.
--   Mirror of engine/shadow-forecast.ts + engine/settlement.ts; change together.
--   Rows already settled are never re-checked (fill-once): 267 historical
--   kickoff_changed voids made under the old 3h / void-before-finished rules
--   would not pass today's rule (diário 2026-11-09, Auditor rodada 2).
--
-- protect_prediction:
--   * INSERT (new): created_at is the server clock; is_pre_match is derived
--     from matches.scheduled_at at that instant; outcome columns start empty.
--   * UPDATE fill-once of the outcome: actual_winner_team_id must be the
--     official winner_team_id of the FINISHED fixture, the frozen snapshot must
--     name the same teams in the same order and an accepted kickoff (mirror of
--     verifyForecastIntegrity), brier/log_loss must match the frozen
--     probability (engine/metrics.ts, EPS 1e-15), resolved_at = server clock.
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

CREATE OR REPLACE FUNCTION public.protect_prediction()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE
  m record;
  snap_kick timestamptz;
  p numeric;
  q numeric;
  y integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Histórico de previsões é imutável e não pode ser apagado.';
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- Server clock and the fixture's own kickoff, never values sent by the app.
    SELECT scheduled_at INTO m FROM public.matches WHERE id = NEW.match_id;
    NEW.created_at := now();
    NEW.is_pre_match := (m.scheduled_at IS NOT NULL AND now() < m.scheduled_at);
    NEW.actual_winner_team_id := NULL;
    NEW.resolved_at := NULL;
    NEW.brier := NULL;
    NEW.log_loss := NULL;
    RETURN NEW;
  END IF;

  -- Every published field is frozen; only the outcome columns may be filled.
  IF NEW.team1_win_prob IS DISTINCT FROM OLD.team1_win_prob
    OR NEW.team2_win_prob IS DISTINCT FROM OLD.team2_win_prob
    OR NEW.confidence IS DISTINCT FROM OLD.confidence
    OR NEW.score_distribution IS DISTINCT FROM OLD.score_distribution
    OR NEW.map_probabilities IS DISTINCT FROM OLD.map_probabilities
    OR NEW.factors IS DISTINCT FROM OLD.factors
    OR NEW.data_quality IS DISTINCT FROM OLD.data_quality
    OR NEW.explanation IS DISTINCT FROM OLD.explanation
    OR NEW.is_pre_match IS DISTINCT FROM OLD.is_pre_match
    OR NEW.inputs_snapshot IS DISTINCT FROM OLD.inputs_snapshot
    OR NEW.model_version_id IS DISTINCT FROM OLD.model_version_id
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR NEW.match_id IS DISTINCT FROM OLD.match_id THEN
    RAISE EXCEPTION 'Previsões registradas são imutáveis; crie uma nova previsão.';
  END IF;
  -- Once resolved, the outcome cannot be rewritten retroactively.
  IF OLD.resolved_at IS NOT NULL THEN
    IF NEW.resolved_at IS DISTINCT FROM OLD.resolved_at
      OR NEW.actual_winner_team_id IS DISTINCT FROM OLD.actual_winner_team_id
      OR NEW.brier IS DISTINCT FROM OLD.brier
      OR NEW.log_loss IS DISTINCT FROM OLD.log_loss THEN
      RAISE EXCEPTION 'Resultado de previsão já resolvido não pode ser alterado.';
    END IF;
    RETURN NEW;
  END IF;
  -- Still open and nothing filled: an unrelated no-op update.
  IF NEW.resolved_at IS NULL AND NEW.actual_winner_team_id IS NULL AND NEW.brier IS NULL AND NEW.log_loss IS NULL THEN
    RETURN NEW;
  END IF;
  -- Fill-once: all four together, only with the official result of the same fixture.
  IF NEW.resolved_at IS NULL OR NEW.actual_winner_team_id IS NULL OR NEW.brier IS NULL OR NEW.log_loss IS NULL THEN
    RAISE EXCEPTION 'prediction_partial_resolution' USING ERRCODE = 'check_violation';
  END IF;
  SELECT status, scheduled_at, team1_id, team2_id, winner_team_id INTO m FROM public.matches WHERE id = OLD.match_id;
  IF m.status IS DISTINCT FROM 'finished' OR m.winner_team_id IS NULL
     OR NEW.actual_winner_team_id IS DISTINCT FROM m.winner_team_id THEN
    RAISE EXCEPTION 'prediction_result_not_official' USING ERRCODE = 'check_violation';
  END IF;
  BEGIN
    snap_kick := (OLD.inputs_snapshot->>'fixtureScheduledAt')::timestamptz;
  EXCEPTION WHEN others THEN
    snap_kick := NULL;
  END;
  IF (OLD.inputs_snapshot->>'team1Id') IS DISTINCT FROM m.team1_id::text
     OR (OLD.inputs_snapshot->>'team2Id') IS DISTINCT FROM m.team2_id::text
     OR snap_kick IS NULL OR m.scheduled_at IS NULL
     OR NOT (m.scheduled_at = snap_kick OR (
          OLD.created_at < snap_kick AND OLD.created_at < m.scheduled_at AND
          abs(extract(epoch FROM (m.scheduled_at - snap_kick))) <= 6 * 3600))
     OR OLD.created_at >= m.scheduled_at THEN
    RAISE EXCEPTION 'prediction_fixture_changed' USING ERRCODE = 'check_violation';
  END IF;
  p := OLD.team1_win_prob;
  y := CASE WHEN m.winner_team_id = m.team1_id THEN 1 ELSE 0 END;
  q := least(1 - 1e-15, greatest(1e-15, p));
  IF abs(NEW.brier - (p - y) ^ 2) > 1e-9
     OR abs(NEW.log_loss - (-ln(CASE WHEN y = 1 THEN q ELSE 1 - q END))) > 1e-9 THEN
    RAISE EXCEPTION 'prediction_bad_score' USING ERRCODE = 'check_violation';
  END IF;
  NEW.resolved_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS predictions_immutable ON public.predictions;
CREATE TRIGGER predictions_immutable BEFORE INSERT OR UPDATE OR DELETE ON public.predictions
  FOR EACH ROW EXECUTE FUNCTION public.protect_prediction();

REVOKE EXECUTE ON FUNCTION public.guard_shadow_forecast() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.protect_prediction() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
