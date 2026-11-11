-- Arena ledger v3 (owner decision 2026-11-11):
--   1. a pick needs a real Polymarket odd read by the server at that moment: without one the
--      insert is refused (`arena_no_odds`); the old "sem odd paga 2,00x" rule ends for new picks;
--   2. the fixture stays open while it is LIVE: status upcoming or live, no 5-minute cutoff;
--   3. a pick made after the kickoff (live) is refused when the market already treats the series
--      as decided (odd below 1.05).
-- Rows already stored keep their own rules_version (v1/v2: "sem odd" rows stay as they are).
-- Everything else of `guard_arena_pick` is unchanged (snapshot stamped from `matches`, Coin
-- balance, daily limit, fill-once outcome).

CREATE OR REPLACE FUNCTION public.guard_arena_pick()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  m record;
  recent integer;
  bal integer;
  trusted boolean := auth.role() = 'service_role';
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() <= 1 THEN
      RAISE EXCEPTION 'arena_pick_immutable' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- Serialize a user's picks so concurrent requests cannot overdraw Coins.
    PERFORM pg_advisory_xact_lock(hashtext('arena:' || NEW.user_id::text));
    SELECT id, status, scheduled_at, format::text AS format, team1_id, team2_id, tournament_id
      INTO m FROM public.matches WHERE id = NEW.match_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'arena_match_unknown' USING ERRCODE = 'check_violation';
    END IF;
    IF m.status::text NOT IN ('upcoming', 'live') OR m.scheduled_at IS NULL THEN
      RAISE EXCEPTION 'arena_match_closed' USING ERRCODE = 'check_violation';
    END IF;
    IF m.team1_id IS NULL OR m.team2_id IS NULL OR m.team1_id = m.team2_id THEN
      RAISE EXCEPTION 'arena_match_teams_unknown' USING ERRCODE = 'check_violation';
    END IF;
    IF m.format IS NULL OR m.format NOT IN ('BO1','BO3','BO5') THEN
      RAISE EXCEPTION 'arena_match_format_unknown' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.picked_team_id IS DISTINCT FROM m.team1_id AND NEW.picked_team_id IS DISTINCT FROM m.team2_id THEN
      RAISE EXCEPTION 'arena_team_not_in_match' USING ERRCODE = 'check_violation';
    END IF;
    SELECT count(*) INTO recent FROM public.arena_picks
      WHERE user_id = NEW.user_id AND created_at > now() - interval '24 hours';
    IF recent >= 60 THEN
      RAISE EXCEPTION 'arena_daily_limit' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.stake_coins IS NULL OR NEW.stake_coins < 1 OR NEW.stake_coins > 1000000 THEN
      RAISE EXCEPTION 'arena_stake_invalid' USING ERRCODE = 'check_violation';
    END IF;
    bal := public.arena_coin_balance(NEW.user_id);
    IF NEW.stake_coins > bal THEN
      RAISE EXCEPTION 'arena_insufficient_coins' USING ERRCODE = 'check_violation';
    END IF;
    -- v3: only the backend may attach the market price, captured moments ago, and without it
    -- there is no pick.
    IF NOT (trusted AND NEW.odds_decimal IS NOT NULL AND NEW.odds_decimal > 1 AND NEW.odds_decimal <= 100
       AND NEW.odds_source = 'polymarket' AND NEW.odds_captured_at IS NOT NULL
       AND NEW.odds_captured_at BETWEEN now() - interval '3 minutes' AND now() + interval '5 seconds') THEN
      RAISE EXCEPTION 'arena_no_odds' USING ERRCODE = 'check_violation';
    END IF;
    IF (m.status::text = 'live' OR m.scheduled_at <= now()) AND NEW.odds_decimal < 1.05 THEN
      RAISE EXCEPTION 'arena_market_decided' USING ERRCODE = 'check_violation';
    END IF;
    NEW.stake_units := CASE WHEN NEW.stake_coins <= 5 THEN 1 WHEN NEW.stake_coins <= 10 THEN 2 WHEN NEW.stake_coins <= 25 THEN 3 WHEN NEW.stake_coins <= 50 THEN 4 ELSE 5 END;
    NEW.id := gen_random_uuid();
    NEW.team1_id := m.team1_id;
    NEW.team2_id := m.team2_id;
    NEW.tournament_id := m.tournament_id;
    NEW.format := m.format;
    NEW.scheduled_at := m.scheduled_at;
    NEW.created_at := now();
    NEW.rules_version := 'arena-ledger-v3';
    NEW.odds_status := 'polymarket_ref';
    NEW.odds_decimal := round(NEW.odds_decimal, 3);
    NEW.outcome := 'pending';
    NEW.settled_at := NULL;
    NEW.winner_team_id := NULL;
    NEW.settle_reason := NULL;
    RETURN NEW;
  END IF;

  IF (to_jsonb(NEW) - 'outcome' - 'settled_at' - 'winner_team_id' - 'settle_reason') IS DISTINCT FROM
     (to_jsonb(OLD) - 'outcome' - 'settled_at' - 'winner_team_id' - 'settle_reason') THEN
    RAISE EXCEPTION 'arena_pick_immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.outcome <> 'pending' THEN
    RAISE EXCEPTION 'arena_pick_already_settled' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.outcome = 'pending' THEN
    RAISE EXCEPTION 'arena_pick_settle_requires_outcome' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.outcome IN ('won','lost') AND (NEW.winner_team_id IS NULL
     OR NEW.winner_team_id NOT IN (OLD.team1_id, OLD.team2_id)
     OR (NEW.outcome = 'won') IS DISTINCT FROM (NEW.winner_team_id = OLD.picked_team_id)) THEN
    RAISE EXCEPTION 'arena_pick_outcome_mismatch' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.outcome = 'void' THEN NEW.winner_team_id := NULL; END IF;
  NEW.settled_at := now();
  RETURN NEW;
END;
$function$;

NOTIFY pgrst, 'reload schema';
