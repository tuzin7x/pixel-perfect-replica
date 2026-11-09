-- Integrations review 2026-11-09: a PandaScore-confirmed reschedule (status 'postponed'
-- with the new time published and the row rechecked in the last 30 min, the
-- schedule-board rule) now gets its kickoff market snapshot like an 'upcoming' fixture.
-- A postponed row we can no longer vouch for ("em verificação") is still rejected.
CREATE OR REPLACE FUNCTION public.guard_market_kickoff_snapshot()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE
  m record;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'market_snapshot_immutable' USING ERRCODE = 'check_violation';
  END IF;
  SELECT id, status, scheduled_at, fetched_at, format::text AS format, team1_id, team2_id
    INTO m FROM public.matches WHERE id = NEW.match_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'market_snapshot_match_unknown' USING ERRCODE = 'check_violation';
  END IF;
  IF m.scheduled_at IS NULL OR m.scheduled_at <= now()
     OR NOT (m.status = 'upcoming'
             OR (m.status = 'postponed' AND m.fetched_at IS NOT NULL
                 AND m.fetched_at >= now() - interval '30 minutes' AND m.fetched_at <= now() + interval '1 minute')) THEN
    RAISE EXCEPTION 'market_snapshot_after_kickoff' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.team1_id IS DISTINCT FROM m.team1_id OR NEW.team2_id IS DISTINCT FROM m.team2_id
     OR NEW.format IS DISTINCT FROM m.format OR NEW.scheduled_at IS DISTINCT FROM m.scheduled_at THEN
    RAISE EXCEPTION 'market_snapshot_fixture_mismatch' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.observed_at > now() + interval '1 minute' OR NEW.observed_at < now() - interval '10 minutes' THEN
    RAISE EXCEPTION 'market_snapshot_observed_at_invalid' USING ERRCODE = 'check_violation';
  END IF;
  NEW.id := gen_random_uuid();
  NEW.created_at := now();
  RETURN NEW;
END;
$function$;
