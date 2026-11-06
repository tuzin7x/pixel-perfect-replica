-- Polymarket odds time series (owner-approved 2026-11-06): one row per fixture
-- every ~20 min from T-48h (every ~5 min in the last hour) until kickoff.
-- Evaluation only (closing-line value of recorded picks); never a model input.
-- Admin-only, append-only, service role writes; post-kickoff rows rejected.
CREATE TABLE IF NOT EXISTS public.polymarket_odds_ticks (
  id bigserial PRIMARY KEY,
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  market_id text NOT NULL,
  observed_at timestamptz NOT NULL,
  scheduled_at timestamptz NOT NULL,
  team1_id uuid NOT NULL,
  team2_id uuid NOT NULL,
  team1_ask numeric, team1_bid numeric, team2_ask numeric, team2_bid numeric,
  tradeable boolean NOT NULL DEFAULT false,
  liquidity text,
  source text NOT NULL DEFAULT 'polymarket',
  source_url text,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pm_ticks_prices CHECK ((team1_ask IS NULL OR (team1_ask > 0 AND team1_ask < 1)) AND (team2_ask IS NULL OR (team2_ask > 0 AND team2_ask < 1)))
);
CREATE INDEX IF NOT EXISTS pm_ticks_match_time ON public.polymarket_odds_ticks (match_id, observed_at DESC);
REVOKE ALL ON public.polymarket_odds_ticks FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.polymarket_odds_ticks TO authenticated;
GRANT ALL ON public.polymarket_odds_ticks TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.polymarket_odds_ticks_id_seq TO service_role;
ALTER TABLE public.polymarket_odds_ticks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read odds ticks" ON public.polymarket_odds_ticks;
CREATE POLICY "Admins read odds ticks" ON public.polymarket_odds_ticks FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

CREATE OR REPLACE FUNCTION public.guard_polymarket_odds_tick()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'odds_tick_immutable' USING ERRCODE = 'check_violation'; END IF;
  NEW.fetched_at := now();
  IF NEW.observed_at > now() + interval '1 minute' OR NEW.observed_at >= NEW.scheduled_at THEN
    RAISE EXCEPTION 'odds_tick_after_kickoff' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS polymarket_odds_ticks_guard ON public.polymarket_odds_ticks;
CREATE TRIGGER polymarket_odds_ticks_guard BEFORE INSERT OR UPDATE OR DELETE ON public.polymarket_odds_ticks
  FOR EACH ROW EXECUTE FUNCTION public.guard_polymarket_odds_tick();
