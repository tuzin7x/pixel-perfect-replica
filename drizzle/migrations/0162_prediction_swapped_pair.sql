-- Bug review 2026-11-10 (owner-approved): recorded Elo forecasts of finished
-- fixtures never resolved when the provider swapped team 1 <-> team 2 of the
-- SAME fixture after the record (10 rows, about 5% of the resolved ones;
-- settlement log `predictionsSkipped.team_reassigned`). Picks and shadow
-- forecasts already accept either orientation (pickSettlementDecision,
-- guard_shadow_forecast, 0110); the prediction guard did not.
--
-- protect_prediction, fill-once of the outcome (the only part that changes):
--   * the frozen snapshot must name the SAME two teams as the fixture, in
--     either slot order (before: same order only). A fixture where a team was
--     really replaced is still refused (`prediction_fixture_changed`);
--   * brier/log_loss are checked against the result of the SNAPSHOT's team 1
--     (`team1_win_prob` is its probability), not of the fixture's slot 1.
--     Same order: identical to 0110. Swapped: the value 0110 would have
--     computed from slot 1 (inverted) is refused (`prediction_bad_score`).
-- Everything else is copied unchanged from 0110: INSERT stamps, frozen
-- columns, resolved rows never rewritten, all four outcome columns together,
-- official winner of a FINISHED fixture, accepted kickoff (same instant or a
-- drift <= 6h recorded before BOTH starts), recorded before the real start,
-- resolved_at = server clock.
-- Mirror of verifyForecastIntegrity / snapshotPairOrientation /
-- snapshotTeam1Outcome (src/lib/engine/forecast-integrity.ts) and
-- predictionResolution (src/lib/engine/settlement.ts); change together.
-- No row is updated here: the open rows resolve by themselves in the next
-- settlement run, and rows already resolved are never re-checked (fill-once).
CREATE OR REPLACE FUNCTION public.protect_prediction()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE
  m record;
  snap_kick timestamptz;
  snap_t1 text;
  snap_t2 text;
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
  snap_t1 := OLD.inputs_snapshot->>'team1Id';
  snap_t2 := OLD.inputs_snapshot->>'team2Id';
  -- Same two teams in either slot order (snapshotPairOrientation); a third team never.
  IF snap_t1 IS NULL OR snap_t2 IS NULL OR snap_t1 = snap_t2
     OR m.team1_id IS NULL OR m.team2_id IS NULL
     OR NOT ((snap_t1 = m.team1_id::text AND snap_t2 = m.team2_id::text) OR
             (snap_t1 = m.team2_id::text AND snap_t2 = m.team1_id::text))
     OR snap_kick IS NULL OR m.scheduled_at IS NULL
     OR NOT (m.scheduled_at = snap_kick OR (
          OLD.created_at < snap_kick AND OLD.created_at < m.scheduled_at AND
          abs(extract(epoch FROM (m.scheduled_at - snap_kick))) <= 6 * 3600))
     OR OLD.created_at >= m.scheduled_at THEN
    RAISE EXCEPTION 'prediction_fixture_changed' USING ERRCODE = 'check_violation';
  END IF;
  p := OLD.team1_win_prob;
  -- The frozen probability is the snapshot's team 1 (snapshotTeam1Outcome), never slot 1.
  y := CASE WHEN m.winner_team_id::text = snap_t1 THEN 1 ELSE 0 END;
  q := least(1 - 1e-15, greatest(1e-15, p));
  IF abs(NEW.brier - (p - y) ^ 2) > 1e-9
     OR abs(NEW.log_loss - (-ln(CASE WHEN y = 1 THEN q ELSE 1 - q END))) > 1e-9 THEN
    RAISE EXCEPTION 'prediction_bad_score' USING ERRCODE = 'check_violation';
  END IF;
  NEW.resolved_at := now();
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.protect_prediction() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
