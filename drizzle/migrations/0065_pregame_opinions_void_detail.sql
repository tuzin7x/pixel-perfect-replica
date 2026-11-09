-- Void audit (quant review 2026-11-09) ON TOP of the hardened guard of 0050 (auditor
-- review): must run AFTER 0050. When a recorded pick is voided, the fixture kickoff and
-- status SEEN at that moment are stored in `void_detail`, so a later provider overwrite
-- of matches.scheduled_at cannot hide why it was voided. void_detail is NULL on insert,
-- may be filled only together with the void outcome (fill-once like the outcome) and
-- stays frozen afterwards. Every 0050 rule is kept unchanged.
-- shadow_forecasts needs no column: its trigger already lets settle_reason be filled
-- once, and the code writes "reason|seen_scheduled_at=...|seen_status=...".
ALTER TABLE public.pregame_opinions ADD COLUMN IF NOT EXISTS void_detail jsonb;

CREATE OR REPLACE FUNCTION public.guard_pregame_opinion()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE m record; same_teams boolean; same_kick boolean;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Palpites registrados não podem ser apagados.'; END IF;
  IF TG_OP='INSERT' THEN
    NEW.recorded_at := now();
    SELECT status, scheduled_at, team1_id, team2_id INTO m FROM public.matches WHERE id = NEW.match_id;
    IF NOT FOUND OR m.scheduled_at IS NULL OR m.scheduled_at <= now() OR NEW.scheduled_at <= now()
       OR m.status NOT IN ('upcoming','postponed') THEN
      RAISE EXCEPTION 'Palpite só pode ser registrado antes do início.' USING ERRCODE = 'check_violation';
    END IF;
    IF m.team1_id IS NULL OR m.team2_id IS NULL OR NOT (
         (m.team1_id = NEW.team1_id AND m.team2_id = NEW.team2_id) OR
         (m.team1_id = NEW.team2_id AND m.team2_id = NEW.team1_id)) THEN
      RAISE EXCEPTION 'Times do palpite não correspondem à partida.' USING ERRCODE = 'check_violation';
    END IF;
    NEW.scheduled_at := m.scheduled_at;
    IF NEW.picked_team_id IS NULL THEN NEW.outcome := 'abstained'; ELSE NEW.outcome := 'pending'; END IF;
    NEW.settled_at := NULL; NEW.winner_team_id := NULL; NEW.void_detail := NULL;
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW)-'outcome'-'settled_at'-'winner_team_id'-'void_detail') IS DISTINCT FROM
     (to_jsonb(OLD)-'outcome'-'settled_at'-'winner_team_id'-'void_detail') THEN
    RAISE EXCEPTION 'Palpite registrado é imutável.';
  END IF;
  IF OLD.outcome <> 'pending' THEN RAISE EXCEPTION 'Resultado do palpite já liquidado.'; END IF;
  IF NEW.void_detail IS NOT NULL AND NEW.outcome <> 'void' THEN
    RAISE EXCEPTION 'Detalhe de anulação só acompanha um palpite anulado.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.outcome = 'pending' THEN
    IF NEW.settled_at IS NOT NULL OR NEW.winner_team_id IS NOT NULL THEN
      RAISE EXCEPTION 'pregame_opinion_pending_has_result' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.outcome NOT IN ('won','lost','void') THEN
    RAISE EXCEPTION 'pregame_opinion_pending_to_abstained' USING ERRCODE = 'check_violation';
  END IF;
  SELECT status, scheduled_at, team1_id, team2_id, winner_team_id INTO m FROM public.matches WHERE id = OLD.match_id;
  same_teams := m.team1_id IS NOT NULL AND m.team2_id IS NOT NULL AND (
    (m.team1_id = OLD.team1_id AND m.team2_id = OLD.team2_id) OR
    (m.team1_id = OLD.team2_id AND m.team2_id = OLD.team1_id));
  same_kick := m.scheduled_at IS NOT NULL AND (m.scheduled_at = OLD.scheduled_at OR (
    OLD.recorded_at < OLD.scheduled_at AND OLD.recorded_at < m.scheduled_at AND
    abs(extract(epoch FROM (m.scheduled_at - OLD.scheduled_at))) <= 6 * 3600));
  IF NEW.outcome = 'void' THEN
    IF NEW.winner_team_id IS NOT NULL THEN
      RAISE EXCEPTION 'pregame_opinion_void_with_winner' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT (m.status = 'cancelled' OR (m.team1_id IS NOT NULL AND m.team2_id IS NOT NULL AND
            (NOT same_teams OR (m.status = 'finished' AND NOT same_kick)))) THEN
      RAISE EXCEPTION 'pregame_opinion_void_without_reason' USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    IF m.status IS DISTINCT FROM 'finished' OR m.winner_team_id IS NULL
       OR NEW.winner_team_id IS DISTINCT FROM m.winner_team_id OR NOT same_teams OR NOT same_kick THEN
      RAISE EXCEPTION 'pregame_opinion_result_not_official' USING ERRCODE = 'check_violation';
    END IF;
    IF (NEW.outcome = 'won') IS DISTINCT FROM (NEW.winner_team_id = OLD.picked_team_id) THEN
      RAISE EXCEPTION 'Resultado não corresponde ao palpite.' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  -- Server clock: a settlement can never be backdated into an already sealed
  -- day of the outcome chain (ledger_outcome_digests).
  NEW.settled_at := now();
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_pregame_opinion() FROM PUBLIC, anon, authenticated;
