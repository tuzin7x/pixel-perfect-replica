-- Integrations review 2026-11-09 (data engineer): CS2 games often start after the
-- planned time. Until now a tick observed at or after the planned kickoff was always
-- rejected, so the last 0-4h before a late real start had no prices and the paper
-- close (last tick <= 30 min before the REAL start) failed. A tick after the planned
-- kickoff is now accepted only while the fixture is still 'upcoming'/'postponed'
-- (never live/finished/cancelled), only for the fixture's current planned time and at
-- most 4h after it. The paper close and CLV still use only ticks before the real start
-- (PandaScore overwrites scheduled_at with begin_at when the game goes live).
CREATE OR REPLACE FUNCTION public.guard_polymarket_odds_tick()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE m_status public.match_status; m_kick timestamptz;
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'odds_tick_immutable' USING ERRCODE = 'check_violation'; END IF;
  NEW.fetched_at := now();
  IF NEW.observed_at > now() + interval '1 minute' THEN
    RAISE EXCEPTION 'odds_tick_after_kickoff' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.observed_at >= NEW.scheduled_at THEN
    SELECT status, scheduled_at INTO m_status, m_kick FROM public.matches WHERE id = NEW.match_id;
    IF m_status IS NULL OR m_status NOT IN ('upcoming', 'postponed') OR m_kick IS NULL
       OR NEW.scheduled_at IS DISTINCT FROM m_kick OR NEW.observed_at >= m_kick + interval '4 hours' THEN
      RAISE EXCEPTION 'odds_tick_after_kickoff' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
