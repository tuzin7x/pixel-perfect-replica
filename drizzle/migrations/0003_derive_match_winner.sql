CREATE OR REPLACE FUNCTION public.derive_match_winner()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- The winner is derived only from an official final score; never guessed.
  IF NEW.status = 'finished'
     AND NEW.team1_score IS NOT NULL AND NEW.team2_score IS NOT NULL
     AND NEW.team1_score <> NEW.team2_score
     AND NEW.team1_id IS NOT NULL AND NEW.team2_id IS NOT NULL THEN
    NEW.winner_team_id := CASE WHEN NEW.team1_score > NEW.team2_score
                               THEN NEW.team1_id ELSE NEW.team2_id END;
  ELSE
    NEW.winner_team_id := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS matches_derive_winner ON public.matches;
CREATE TRIGGER matches_derive_winner
BEFORE INSERT OR UPDATE OF status, team1_score, team2_score, team1_id, team2_id, winner_team_id
ON public.matches
FOR EACH ROW EXECUTE FUNCTION public.derive_match_winner();