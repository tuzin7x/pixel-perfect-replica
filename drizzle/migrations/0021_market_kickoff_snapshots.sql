-- Market benchmark (evaluation only): one Polymarket series-winner quote per
-- fixture, observed by server code in the last minutes BEFORE kickoff.
-- Odds never feed any model: this table is read only to compare already
-- recorded forecasts against the market (log loss, closing-price ROI).
-- Append-only research ledger: the trigger stamps the server clock, rejects
-- post-kickoff or inconsistent rows and forbids UPDATE/DELETE.
CREATE TABLE IF NOT EXISTS public.market_kickoff_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id),
  source text NOT NULL,
  market_id text NOT NULL,
  market_url text,
  team1_id uuid NOT NULL REFERENCES public.teams(id),
  team2_id uuid NOT NULL REFERENCES public.teams(id),
  format text NOT NULL,
  scheduled_at timestamptz NOT NULL,
  observed_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  team1_ask numeric,
  team1_bid numeric,
  team2_ask numeric,
  team2_bid numeric,
  tradeable boolean NOT NULL,
  liquidity text NOT NULL,
  CONSTRAINT market_snapshots_source_known CHECK (source IN ('polymarket')),
  CONSTRAINT market_snapshots_format_known CHECK (format IN ('BO1','BO3','BO5')),
  CONSTRAINT market_snapshots_prices_range CHECK (
    (team1_ask IS NULL OR (team1_ask > 0 AND team1_ask < 1)) AND
    (team2_ask IS NULL OR (team2_ask > 0 AND team2_ask < 1)) AND
    (team1_bid IS NULL OR (team1_bid > 0 AND team1_bid < 1)) AND
    (team2_bid IS NULL OR (team2_bid > 0 AND team2_bid < 1))),
  CONSTRAINT market_snapshots_one_per_source UNIQUE (match_id, source)
);
CREATE INDEX IF NOT EXISTS market_snapshots_scheduled ON public.market_kickoff_snapshots (scheduled_at DESC);

REVOKE ALL ON public.market_kickoff_snapshots FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.market_kickoff_snapshots TO authenticated;
GRANT ALL ON public.market_kickoff_snapshots TO service_role;

ALTER TABLE public.market_kickoff_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read market snapshots" ON public.market_kickoff_snapshots;
CREATE POLICY "Admins read market snapshots" ON public.market_kickoff_snapshots
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

CREATE OR REPLACE FUNCTION public.guard_market_kickoff_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  m record;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'market_snapshot_immutable' USING ERRCODE = 'check_violation';
  END IF;
  SELECT id, status, scheduled_at, format::text AS format, team1_id, team2_id
    INTO m FROM public.matches WHERE id = NEW.match_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'market_snapshot_match_unknown' USING ERRCODE = 'check_violation';
  END IF;
  IF m.status <> 'upcoming' OR m.scheduled_at IS NULL OR m.scheduled_at <= now() THEN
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
$$;

DROP TRIGGER IF EXISTS market_kickoff_snapshots_guard ON public.market_kickoff_snapshots;
CREATE TRIGGER market_kickoff_snapshots_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.market_kickoff_snapshots
  FOR EACH ROW EXECUTE FUNCTION public.guard_market_kickoff_snapshot();
