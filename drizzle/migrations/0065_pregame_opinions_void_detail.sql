-- Void audit (quant review 2026-11-09). When a recorded pick is voided, the
-- fixture kickoff and status SEEN at that moment are stored with the reason, so a
-- later provider overwrite of matches.scheduled_at cannot hide why it was voided.
-- shadow_forecasts needs no column: its trigger already lets settle_reason be
-- filled once, and the code now writes "reason|seen_scheduled_at=...|seen_status=...".
-- Same trigger body as before, plus: void_detail is NULL on insert, may be
-- filled only together with the void outcome (fill-once like the outcome), and
-- stays frozen afterwards. Nothing else becomes mutable.
ALTER TABLE public.pregame_opinions ADD COLUMN IF NOT EXISTS void_detail jsonb;

CREATE OR REPLACE FUNCTION public.guard_pregame_opinion()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Palpites registrados não podem ser apagados.'; END IF;
  IF TG_OP='INSERT' THEN
    NEW.recorded_at := now();
    IF NEW.scheduled_at <= now() THEN
      RAISE EXCEPTION 'Palpite só pode ser registrado antes do início.';
    END IF;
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
    RAISE EXCEPTION 'Detalhe de anulação só acompanha um palpite anulado.';
  END IF;
  IF NEW.outcome IN ('won','lost') AND (NEW.winner_team_id IS NULL OR
     (NEW.outcome='won') IS DISTINCT FROM (NEW.winner_team_id=NEW.picked_team_id)) THEN
    RAISE EXCEPTION 'Resultado não corresponde ao palpite.';
  END IF;
  RETURN NEW;
END $function$;
