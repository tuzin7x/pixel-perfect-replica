CREATE OR REPLACE FUNCTION public.protect_prediction()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Histórico de previsões é imutável e não pode ser apagado.';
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
  IF OLD.resolved_at IS NOT NULL AND (
       NEW.resolved_at IS DISTINCT FROM OLD.resolved_at
    OR NEW.actual_winner_team_id IS DISTINCT FROM OLD.actual_winner_team_id
    OR NEW.brier IS DISTINCT FROM OLD.brier
    OR NEW.log_loss IS DISTINCT FROM OLD.log_loss) THEN
    RAISE EXCEPTION 'Resultado de previsão já resolvido não pode ser alterado.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS predictions_immutable ON public.predictions;
CREATE TRIGGER predictions_immutable
BEFORE UPDATE OR DELETE ON public.predictions
FOR EACH ROW EXECUTE FUNCTION public.protect_prediction();