-- Prediction Arena v2: virtual Coins (no money), stake in Coins, server-captured
-- market price for XP/payout. Balance is DERIVED from the ledger (never stored).
ALTER TABLE public.arena_picks ADD COLUMN stake_coins integer;
ALTER TABLE public.arena_picks DROP CONSTRAINT arena_picks_odds_status_known;
ALTER TABLE public.arena_picks ADD CONSTRAINT arena_picks_odds_status_known
  CHECK (odds_status IN ('sem_odds','polymarket_ref'));
ALTER TABLE public.arena_picks ADD CONSTRAINT arena_picks_stake_coins_allowed
  CHECK (stake_coins IS NULL OR stake_coins IN (5,10,25,50,100));

CREATE TABLE public.arena_coin_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  claim_day date NOT NULL,
  amount integer NOT NULL DEFAULT 5 CHECK (amount = 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT arena_coin_claims_once_per_day UNIQUE (user_id, claim_day)
);
GRANT SELECT ON public.arena_coin_claims TO authenticated;
GRANT ALL ON public.arena_coin_claims TO service_role;
ALTER TABLE public.arena_coin_claims ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own coin claims select" ON public.arena_coin_claims
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- Balance = 50 initial + daily claims - stakes + payouts (won: floor(stake * odd),
-- odd 2.00 when no market price was captured) + refunds (void).
-- SECURITY INVOKER: RLS limits a user to their own rows.
CREATE OR REPLACE FUNCTION public.arena_coin_balance(_uid uuid)
RETURNS integer
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT 50
    + COALESCE((SELECT sum(amount) FROM public.arena_coin_claims WHERE user_id = _uid), 0)::integer
    - COALESCE((SELECT sum(stake_coins) FROM public.arena_picks WHERE user_id = _uid AND stake_coins IS NOT NULL), 0)::integer
    + COALESCE((SELECT sum(floor(stake_coins * COALESCE(odds_decimal, 2.0))) FROM public.arena_picks
        WHERE user_id = _uid AND outcome = 'won' AND stake_coins IS NOT NULL), 0)::integer
    + COALESCE((SELECT sum(stake_coins) FROM public.arena_picks
        WHERE user_id = _uid AND outcome = 'void' AND stake_coins IS NOT NULL), 0)::integer
$$;
REVOKE EXECUTE ON FUNCTION public.arena_coin_balance(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.arena_coin_balance(uuid) TO authenticated, service_role;

-- +5 Coins once per São Paulo calendar day, for the caller only.
CREATE OR REPLACE FUNCTION public.claim_daily_coins()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  d date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  inserted boolean;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'arena_auth_required' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = uid) THEN
    RAISE EXCEPTION 'arena_profile_missing' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO public.arena_coin_claims(user_id, claim_day, amount) VALUES (uid, d, 5)
    ON CONFLICT (user_id, claim_day) DO NOTHING;
  GET DIAGNOSTICS inserted = ROW_COUNT;
  RETURN jsonb_build_object('claimed', inserted, 'day', d, 'balance', public.arena_coin_balance(uid));
END;
$$;
REVOKE EXECUTE ON FUNCTION public.claim_daily_coins() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_daily_coins() TO authenticated;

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
    IF m.status <> 'upcoming' OR m.scheduled_at IS NULL THEN
      RAISE EXCEPTION 'arena_match_closed' USING ERRCODE = 'check_violation';
    END IF;
    IF m.scheduled_at <= now() + interval '5 minutes' THEN
      RAISE EXCEPTION 'arena_cutoff_passed' USING ERRCODE = 'check_violation';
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
    IF NEW.stake_coins IS NULL OR NEW.stake_coins NOT IN (5,10,25,50,100) THEN
      RAISE EXCEPTION 'arena_stake_invalid' USING ERRCODE = 'check_violation';
    END IF;
    bal := public.arena_coin_balance(NEW.user_id);
    IF NEW.stake_coins > bal THEN
      RAISE EXCEPTION 'arena_insufficient_coins' USING ERRCODE = 'check_violation';
    END IF;
    NEW.stake_units := CASE NEW.stake_coins WHEN 5 THEN 1 WHEN 10 THEN 2 WHEN 25 THEN 3 WHEN 50 THEN 4 ELSE 5 END;
    NEW.id := gen_random_uuid();
    NEW.team1_id := m.team1_id;
    NEW.team2_id := m.team2_id;
    NEW.tournament_id := m.tournament_id;
    NEW.format := m.format;
    NEW.scheduled_at := m.scheduled_at;
    NEW.created_at := now();
    NEW.rules_version := 'arena-ledger-v2';
    -- Only the backend may attach a market price, captured moments ago.
    IF trusted AND NEW.odds_decimal IS NOT NULL AND NEW.odds_decimal > 1 AND NEW.odds_decimal <= 100
       AND NEW.odds_source = 'polymarket' AND NEW.odds_captured_at IS NOT NULL
       AND NEW.odds_captured_at BETWEEN now() - interval '3 minutes' AND now() + interval '5 seconds' THEN
      NEW.odds_status := 'polymarket_ref';
      NEW.odds_decimal := round(NEW.odds_decimal, 3);
    ELSE
      NEW.odds_status := 'sem_odds';
      NEW.odds_decimal := NULL;
      NEW.odds_source := NULL;
      NEW.odds_captured_at := NULL;
    END IF;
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