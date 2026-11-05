-- Arena Coins v3 (owner-approved 2026-11-05): the owner (admin) can send Coins
-- to members, and stakes may be any whole amount (1..1.000.000) up to the
-- balance. Coins are virtual (no money). Grants are append-only; only the
-- admin RPC writes them. Balance = 50 + claims + grants - stakes + payouts.

CREATE TABLE IF NOT EXISTS public.arena_coin_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  amount integer NOT NULL,
  note text,
  granted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT arena_coin_grants_amount CHECK (amount BETWEEN 1 AND 1000000),
  CONSTRAINT arena_coin_grants_note CHECK (note IS NULL OR char_length(note) <= 140)
);
CREATE INDEX IF NOT EXISTS arena_coin_grants_user ON public.arena_coin_grants (user_id, created_at DESC);
REVOKE ALL ON public.arena_coin_grants FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.arena_coin_grants TO authenticated;
GRANT ALL ON public.arena_coin_grants TO service_role;
ALTER TABLE public.arena_coin_grants ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Own or admin read grants" ON public.arena_coin_grants;
CREATE POLICY "Own or admin read grants" ON public.arena_coin_grants FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

CREATE OR REPLACE FUNCTION public.guard_arena_coin_grant()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'arena_grant_immutable' USING ERRCODE = 'check_violation'; END IF;
  NEW.created_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS arena_coin_grants_guard ON public.arena_coin_grants;
CREATE TRIGGER arena_coin_grants_guard BEFORE INSERT OR UPDATE OR DELETE ON public.arena_coin_grants
  FOR EACH ROW EXECUTE FUNCTION public.guard_arena_coin_grant();

CREATE OR REPLACE FUNCTION public.arena_coin_balance(_uid uuid)
RETURNS integer LANGUAGE sql STABLE SET search_path TO 'public' AS $function$
  SELECT 50
    + COALESCE((SELECT sum(amount) FROM public.arena_coin_claims WHERE user_id = _uid), 0)::integer
    + COALESCE((SELECT sum(amount) FROM public.arena_coin_grants WHERE user_id = _uid), 0)::integer
    - COALESCE((SELECT sum(stake_coins) FROM public.arena_picks WHERE user_id = _uid AND stake_coins IS NOT NULL), 0)::integer
    + COALESCE((SELECT sum(floor(stake_coins * COALESCE(odds_decimal, 2.0))) FROM public.arena_picks
        WHERE user_id = _uid AND outcome = 'won' AND stake_coins IS NOT NULL), 0)::integer
    + COALESCE((SELECT sum(stake_coins) FROM public.arena_picks
        WHERE user_id = _uid AND outcome = 'void' AND stake_coins IS NOT NULL), 0)::integer
$function$;

-- Admin-only: send Coins to a member (minted, append-only, audited).
CREATE OR REPLACE FUNCTION public.admin_grant_coins(_to uuid, _amount integer, _note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL OR NOT public.has_role(uid, 'admin') THEN
    RAISE EXCEPTION 'arena_grant_forbidden' USING ERRCODE = '42501';
  END IF;
  IF _amount IS NULL OR _amount < 1 OR _amount > 1000000 THEN
    RAISE EXCEPTION 'arena_grant_amount' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _to) THEN
    RAISE EXCEPTION 'arena_profile_missing' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO public.arena_coin_grants(user_id, amount, note, granted_by)
    VALUES (_to, _amount, NULLIF(left(btrim(coalesce(_note, '')), 140), ''), uid);
  RETURN jsonb_build_object('ok', true, 'balance', public.arena_coin_balance(_to));
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_grant_coins(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_grant_coins(uuid, integer, text) TO authenticated, service_role;

-- Any whole stake up to the balance (stake_units becomes a 1..5 size bucket).
ALTER TABLE public.arena_picks DROP CONSTRAINT IF EXISTS arena_picks_stake_coins_allowed;
ALTER TABLE public.arena_picks ADD CONSTRAINT arena_picks_stake_coins_allowed
  CHECK (stake_coins IS NULL OR stake_coins BETWEEN 1 AND 1000000);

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
    IF NEW.stake_coins IS NULL OR NEW.stake_coins < 1 OR NEW.stake_coins > 1000000 THEN
      RAISE EXCEPTION 'arena_stake_invalid' USING ERRCODE = 'check_violation';
    END IF;
    bal := public.arena_coin_balance(NEW.user_id);
    IF NEW.stake_coins > bal THEN
      RAISE EXCEPTION 'arena_insufficient_coins' USING ERRCODE = 'check_violation';
    END IF;
    NEW.stake_units := CASE WHEN NEW.stake_coins <= 5 THEN 1 WHEN NEW.stake_coins <= 10 THEN 2 WHEN NEW.stake_coins <= 25 THEN 3 WHEN NEW.stake_coins <= 50 THEN 4 ELSE 5 END;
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

