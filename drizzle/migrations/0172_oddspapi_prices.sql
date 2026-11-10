-- OddsPapi free plan (250 requests a month): price history of the match-winner market of
-- reference books (Pinnacle, bet365, one .bet.br book) for FINISHED fixtures, one request per
-- fixture (`/v4/historical-odds`), plus one fixtures list a day to find the provider's id.
-- Evaluation only (closing price / CLV of picks already recorded): odds never feed a pick
-- model (R04), nothing here is read by the pick, the gate or the stake.
--
--   oddspapi_requests       every request the collector made (the monthly quota is counted here);
--   oddspapi_fixture_links  our fixture <-> the provider's fixture (same two teams, start within 3 h);
--   oddspapi_price_points   one row per book and change of the winner price, before the real start.
--
-- All three are append-only: INSERT only, by the service role; admins read; no UPDATE, DELETE
-- or TRUNCATE for any role (trigger + privileges, as 0170).

CREATE TABLE IF NOT EXISTS public.oddspapi_requests (
  id bigserial PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('fixtures', 'historical')),
  fixture_ref text CHECK (fixture_ref ~ '^[A-Za-z0-9]{6,40}$'),
  match_id uuid REFERENCES public.matches(id) ON DELETE CASCADE,
  http_status integer NOT NULL CHECK (http_status BETWEEN 0 AND 599),
  items integer NOT NULL DEFAULT 0 CHECK (items >= 0),
  requested_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS oddspapi_requests_at ON public.oddspapi_requests (requested_at DESC);
CREATE INDEX IF NOT EXISTS oddspapi_requests_fixture ON public.oddspapi_requests (fixture_ref);

CREATE TABLE IF NOT EXISTS public.oddspapi_fixture_links (
  match_id uuid PRIMARY KEY REFERENCES public.matches(id) ON DELETE CASCADE,
  fixture_ref text NOT NULL UNIQUE CHECK (fixture_ref ~ '^[A-Za-z0-9]{6,40}$'),
  participant1_name text NOT NULL CHECK (length(participant1_name) BETWEEN 1 AND 120),
  participant2_name text NOT NULL CHECK (length(participant2_name) BETWEEN 1 AND 120),
  swapped boolean NOT NULL,
  start_time timestamptz NOT NULL,
  true_start_time timestamptz,
  tournament_ref integer,
  source_id text NOT NULL DEFAULT 'oddspapi' CHECK (source_id = 'oddspapi'),
  source_url text NOT NULL CHECK (source_url ~ '^https://api\.oddspapi\.io/' AND source_url !~* 'apikey' AND length(source_url) <= 300),
  fetched_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.oddspapi_price_points (
  id bigserial PRIMARY KEY,
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  fixture_ref text NOT NULL CHECK (fixture_ref ~ '^[A-Za-z0-9]{6,40}$'),
  bookmaker text NOT NULL CHECK (bookmaker ~ '^[a-z0-9._-]{2,40}$'),
  observed_at timestamptz NOT NULL,
  team1_price real CHECK (team1_price > 1),
  team2_price real CHECK (team2_price > 1),
  active boolean NOT NULL,
  swapped boolean NOT NULL,
  scheduled_at timestamptz NOT NULL,
  source_id text NOT NULL DEFAULT 'oddspapi' CHECK (source_id = 'oddspapi'),
  source_url text NOT NULL CHECK (source_url ~ '^https://api\.oddspapi\.io/' AND source_url !~* 'apikey' AND length(source_url) <= 300),
  fetched_at timestamptz NOT NULL DEFAULT now(),
  CHECK (team1_price IS NOT NULL OR team2_price IS NOT NULL),
  UNIQUE (match_id, bookmaker, observed_at)
);
CREATE INDEX IF NOT EXISTS oddspapi_price_points_match ON public.oddspapi_price_points (match_id, bookmaker, observed_at);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['oddspapi_requests', 'oddspapi_fixture_links', 'oddspapi_price_points'] LOOP
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated, service_role', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT ON public.%I TO service_role', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "Admins read %s" ON public.%I', t, t);
    EXECUTE format('CREATE POLICY "Admins read %s" ON public.%I FOR SELECT TO authenticated USING (public.has_role(auth.uid(), ''admin''))', t, t);
  END LOOP;
END $$;
GRANT USAGE, SELECT ON SEQUENCE public.oddspapi_requests_id_seq TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.oddspapi_price_points_id_seq TO service_role;

-- Append-only guard: INSERT stamps the server clock; a price point must be BEFORE the fixture's
-- own start as the row states it (pre-kickoff only, like polymarket_odds_ticks).
CREATE OR REPLACE FUNCTION public.guard_oddspapi_append_only()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'oddspapi_row_immutable' USING ERRCODE = 'check_violation'; END IF;
  IF TG_TABLE_NAME = 'oddspapi_requests' THEN
    NEW.requested_at := now();
    RETURN NEW;
  END IF;
  NEW.fetched_at := now();
  -- Nested on purpose: the link table has no observed_at, and plpgsql resolves both sides of an AND.
  IF TG_TABLE_NAME = 'oddspapi_price_points' THEN
    IF NOT (NEW.observed_at < NEW.scheduled_at) THEN
      RAISE EXCEPTION 'oddspapi_point_after_start' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_oddspapi_append_only() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['oddspapi_requests', 'oddspapi_fixture_links', 'oddspapi_price_points'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', t || '_guard', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.guard_oddspapi_append_only()', t || '_guard', t);
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', t || '_no_truncate', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.guard_oddspapi_append_only()', t || '_no_truncate', t);
  END LOOP;
END $$;

COMMENT ON TABLE public.oddspapi_price_points IS
  'Pre-kickoff price history of the match-winner market per bookmaker (OddsPapi historical-odds), append-only. Evaluation only (closing price, CLV); never a model input.';

NOTIFY pgrst, 'reload schema';
