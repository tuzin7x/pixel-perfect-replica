CREATE OR REPLACE FUNCTION public.derive_match_winner()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  needed integer;
  hi integer;
  lo integer;
BEGIN
  NEW.winner_team_id := NULL;
  -- Only a finished match with both teams and a final score that is
  -- consistent with its series format gets a winner. Cancelled, tied,
  -- unknown-format or impossible scores never produce a winner.
  IF NEW.status <> 'finished'
     OR NEW.team1_id IS NULL OR NEW.team2_id IS NULL
     OR NEW.team1_score IS NULL OR NEW.team2_score IS NULL
     OR NEW.team1_score = NEW.team2_score
     OR NEW.format IS NULL THEN
    RETURN NEW;
  END IF;
  needed := CASE NEW.format WHEN 'BO1' THEN 1 WHEN 'BO3' THEN 2 WHEN 'BO5' THEN 3 END;
  hi := greatest(NEW.team1_score, NEW.team2_score);
  lo := least(NEW.team1_score, NEW.team2_score);
  IF hi = needed AND lo >= 0 AND lo < needed THEN
    NEW.winner_team_id := CASE WHEN NEW.team1_score > NEW.team2_score
                               THEN NEW.team1_id ELSE NEW.team2_id END;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS matches_derive_winner ON public.matches;
CREATE TRIGGER matches_derive_winner
BEFORE INSERT OR UPDATE OF status, format, team1_score, team2_score, team1_id, team2_id, winner_team_id
ON public.matches
FOR EACH ROW EXECUTE FUNCTION public.derive_match_winner();