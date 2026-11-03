CREATE OR REPLACE FUNCTION public.claim_daily_coins()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  d date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  n integer;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'arena_auth_required' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = uid) THEN
    RAISE EXCEPTION 'arena_profile_missing' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO public.arena_coin_claims(user_id, claim_day, amount) VALUES (uid, d, 5)
    ON CONFLICT (user_id, claim_day) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN jsonb_build_object('claimed', n > 0, 'day', d, 'balance', public.arena_coin_balance(uid));
END;
$$;
REVOKE EXECUTE ON FUNCTION public.claim_daily_coins() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_daily_coins() TO authenticated;