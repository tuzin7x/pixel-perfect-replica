-- Development migration; applying it to a shared environment is a separate operation.
-- Prospective Terminal observations only: never an official pick, result or settlement.
-- Requires 0180's immutable-ledger functions and the existing matches/odds-tick schema.
-- The authenticated server verifies the unique Gamma condition/outcome before INSERT;
-- ticks carry the numeric market_id, not the on-chain condition or outcome label.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.terminal_initial_signals (
  condition_id text PRIMARY KEY CHECK (condition_id ~ '^0x[0-9a-f]{64}$'),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE RESTRICT,
  market_id text NOT NULL CHECK (market_id ~ '^[1-9][0-9]{0,17}$'),
  scheduled_at timestamptz NOT NULL CHECK (isfinite(scheduled_at)),
  market_start_at timestamptz NOT NULL CHECK (isfinite(market_start_at)),
  format text NOT NULL CHECK (format IN ('BO1', 'BO3', 'BO5')),
  team1_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
  team2_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
  selected_team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
  outcome text NOT NULL CHECK (outcome = btrim(outcome) AND length(outcome) BETWEEN 1 AND 140),
  book_price numeric NOT NULL CHECK (book_price > 0 AND book_price < 1),
  score smallint NOT NULL CHECK (score BETWEEN 70 AND 100),
  rule_version text NOT NULL DEFAULT 'initial-price-v1' CHECK (rule_version = 'initial-price-v1'),
  observed_at timestamptz NOT NULL CHECK (isfinite(observed_at)),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK (isfinite(recorded_at)),
  opening_tick_id bigint NOT NULL REFERENCES public.polymarket_odds_ticks(id) ON DELETE RESTRICT CHECK (opening_tick_id > 0),
  quote_tick_id bigint NOT NULL REFERENCES public.polymarket_odds_ticks(id) ON DELETE RESTRICT CHECK (quote_tick_id > 0),
  opening_team1_mid numeric NOT NULL CHECK (opening_team1_mid > 0 AND opening_team1_mid < 1),
  opening_team2_mid numeric NOT NULL CHECK (opening_team2_mid > 0 AND opening_team2_mid < 1),
  quote_team1_mid numeric NOT NULL CHECK (quote_team1_mid > 0 AND quote_team1_mid < 1),
  quote_team2_mid numeric NOT NULL CHECK (quote_team2_mid > 0 AND quote_team2_mid < 1),
  source_id text NOT NULL DEFAULT 'polymarket' CHECK (source_id = 'polymarket'),
  source_url text NOT NULL CHECK (
    source_url ~ '^https://polymarket[.]com/event/cs2-[a-z0-9-]+$'
    AND length(source_url) <= 240
  ),
  fetched_at timestamptz NOT NULL CHECK (isfinite(fetched_at)),
  CHECK (team1_id <> team2_id AND selected_team_id IN (team1_id, team2_id))
);
CREATE INDEX terminal_initial_signals_recorded ON public.terminal_initial_signals(recorded_at DESC);
CREATE INDEX terminal_initial_signals_match ON public.terminal_initial_signals(match_id);
COMMENT ON TABLE public.terminal_initial_signals IS
  'Immutable prospective Terminal signal; one first recorded observation per condition. Display/research only, isolated from official picks.';
COMMENT ON COLUMN public.terminal_initial_signals.observed_at IS
  'Evaluation cutoff after verifying the catalog and before reading stored ticks; never a backdated event time.';
COMMENT ON COLUMN public.terminal_initial_signals.recorded_at IS
  'Always stamped by the INSERT guard using the database clock; caller values are ignored.';

CREATE FUNCTION public.guard_terminal_initial_signal()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $guard$
DECLARE
  fixture public.matches%ROWTYPE;
  opening_tick public.polymarket_odds_ticks%ROWTYPE;
  quote_tick public.polymarket_odds_ticks%ROWTYPE;
  first_tick_id bigint;
  latest_tick_id bigint;
  opening1 numeric;
  opening2 numeric;
  quote1 numeric;
  quote2 numeric;
  selected_ask numeric;
  movement numeric;
BEGIN
  -- Hold the fixture stable until this transaction ends, including status and kickoff.
  SELECT * INTO fixture FROM public.matches WHERE id = NEW.match_id FOR SHARE;
  IF NOT FOUND OR fixture.status::text IS DISTINCT FROM 'upcoming'
    OR fixture.scheduled_at IS DISTINCT FROM NEW.scheduled_at
    OR fixture.team1_id IS DISTINCT FROM NEW.team1_id
    OR fixture.team2_id IS DISTINCT FROM NEW.team2_id
    OR fixture.format::text IS DISTINCT FROM NEW.format THEN
    RAISE EXCEPTION 'terminal_signal_fixture_mismatch' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO opening_tick FROM public.polymarket_odds_ticks WHERE id = NEW.opening_tick_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'terminal_signal_opening_missing' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO quote_tick FROM public.polymarket_odds_ticks WHERE id = NEW.quote_tick_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'terminal_signal_quote_missing' USING ERRCODE = '23514';
  END IF;
  IF opening_tick.match_id IS DISTINCT FROM NEW.match_id OR quote_tick.match_id IS DISTINCT FROM NEW.match_id
    OR opening_tick.market_id IS DISTINCT FROM NEW.market_id OR quote_tick.market_id IS DISTINCT FROM NEW.market_id
    OR opening_tick.scheduled_at IS DISTINCT FROM NEW.scheduled_at OR quote_tick.scheduled_at IS DISTINCT FROM NEW.scheduled_at
    OR opening_tick.team1_id IS DISTINCT FROM NEW.team1_id OR quote_tick.team1_id IS DISTINCT FROM NEW.team1_id
    OR opening_tick.team2_id IS DISTINCT FROM NEW.team2_id OR quote_tick.team2_id IS DISTINCT FROM NEW.team2_id
    OR opening_tick.source IS DISTINCT FROM 'polymarket' OR quote_tick.source IS DISTINCT FROM 'polymarket'
    OR opening_tick.source_id IS DISTINCT FROM 'polymarket' OR quote_tick.source_id IS DISTINCT FROM 'polymarket'
    OR opening_tick.tradeable IS DISTINCT FROM true OR quote_tick.tradeable IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'terminal_signal_tick_scope_mismatch' USING ERRCODE = '23514';
  END IF;

  -- The opening is the first tradeable tick known at evaluation, not the first
  -- conveniently valid price. The latest tick includes a closed/invalid book.
  SELECT id INTO first_tick_id FROM public.polymarket_odds_ticks
   WHERE match_id = NEW.match_id AND market_id = NEW.market_id
     AND scheduled_at = NEW.scheduled_at AND team1_id = NEW.team1_id AND team2_id = NEW.team2_id
     AND source = 'polymarket' AND observed_at <= NEW.observed_at AND fetched_at <= NEW.observed_at AND tradeable = true
   ORDER BY observed_at ASC, id ASC LIMIT 1;
  SELECT id INTO latest_tick_id FROM public.polymarket_odds_ticks
   WHERE match_id = NEW.match_id AND market_id = NEW.market_id
     AND scheduled_at = NEW.scheduled_at AND team1_id = NEW.team1_id AND team2_id = NEW.team2_id
     AND source = 'polymarket' AND observed_at <= NEW.observed_at AND fetched_at <= NEW.observed_at
   ORDER BY observed_at DESC, id DESC LIMIT 1;
  IF first_tick_id IS DISTINCT FROM NEW.opening_tick_id OR latest_tick_id IS DISTINCT FROM NEW.quote_tick_id
    OR opening_tick.observed_at >= quote_tick.observed_at THEN
    RAISE EXCEPTION 'terminal_signal_tick_order' USING ERRCODE = '23514';
  END IF;

  -- Stamp after the reads/fixture lock, so waiting on I/O cannot extend freshness.
  NEW.recorded_at := clock_timestamp();
  IF NOT (isfinite(NEW.scheduled_at) AND isfinite(NEW.market_start_at)
      AND isfinite(NEW.observed_at) AND isfinite(NEW.fetched_at)
      AND isfinite(opening_tick.observed_at) AND isfinite(opening_tick.fetched_at)
      AND isfinite(quote_tick.observed_at) AND isfinite(quote_tick.fetched_at))
    OR abs(extract(epoch FROM NEW.market_start_at - NEW.scheduled_at)) > 15 * 60
    OR NEW.fetched_at > NEW.observed_at OR NEW.observed_at > NEW.recorded_at
    OR NEW.recorded_at - NEW.observed_at > interval '120 seconds'
    OR NEW.recorded_at >= least(NEW.scheduled_at, NEW.market_start_at)
    OR opening_tick.observed_at > opening_tick.fetched_at OR opening_tick.fetched_at > NEW.observed_at
    OR quote_tick.observed_at > quote_tick.fetched_at OR quote_tick.fetched_at > NEW.observed_at THEN
    RAISE EXCEPTION 'terminal_signal_invalid_time' USING ERRCODE = '23514';
  END IF;
  IF NEW.observed_at - quote_tick.observed_at > interval '120 seconds'
    OR NEW.recorded_at - quote_tick.observed_at > interval '120 seconds' THEN
    RAISE EXCEPTION 'terminal_signal_stale_quote' USING ERRCODE = '23514';
  END IF;
  IF NEW.fetched_at IS DISTINCT FROM quote_tick.fetched_at THEN
    RAISE EXCEPTION 'terminal_signal_provenance_mismatch' USING ERRCODE = '23514';
  END IF;

  IF opening_tick.team1_bid IS NULL OR opening_tick.team1_ask IS NULL
    OR opening_tick.team2_bid IS NULL OR opening_tick.team2_ask IS NULL
    OR quote_tick.team1_bid IS NULL OR quote_tick.team1_ask IS NULL
    OR quote_tick.team2_bid IS NULL OR quote_tick.team2_ask IS NULL
    OR NOT (0 < opening_tick.team1_bid AND opening_tick.team1_bid <= opening_tick.team1_ask AND opening_tick.team1_ask < 1
      AND 0 < opening_tick.team2_bid AND opening_tick.team2_bid <= opening_tick.team2_ask AND opening_tick.team2_ask < 1
      AND 0 < quote_tick.team1_bid AND quote_tick.team1_bid <= quote_tick.team1_ask AND quote_tick.team1_ask < 1
      AND 0 < quote_tick.team2_bid AND quote_tick.team2_bid <= quote_tick.team2_ask AND quote_tick.team2_ask < 1) THEN
    RAISE EXCEPTION 'terminal_signal_invalid_book' USING ERRCODE = '23514';
  END IF;
  opening1 := (opening_tick.team1_bid + opening_tick.team1_ask) / 2;
  opening2 := (opening_tick.team2_bid + opening_tick.team2_ask) / 2;
  quote1 := (quote_tick.team1_bid + quote_tick.team1_ask) / 2;
  quote2 := (quote_tick.team2_bid + quote_tick.team2_ask) / 2;
  selected_ask := CASE WHEN NEW.selected_team_id = NEW.team1_id THEN quote_tick.team1_ask ELSE quote_tick.team2_ask END;
  IF abs(NEW.opening_team1_mid - opening1) > 1e-9 OR abs(NEW.opening_team2_mid - opening2) > 1e-9
    OR abs(NEW.quote_team1_mid - quote1) > 1e-9 OR abs(NEW.quote_team2_mid - quote2) > 1e-9
    OR abs(NEW.book_price - selected_ask) > 1e-9 THEN
    RAISE EXCEPTION 'terminal_signal_evidence_mismatch' USING ERRCODE = '23514';
  END IF;
  -- Normalize to nine decimals in TS and SQL before the final integer rounding.
  movement := CASE WHEN NEW.selected_team_id = NEW.team1_id
    THEN least(quote1 - opening1, opening2 - quote2)
    ELSE least(quote2 - opening2, opening1 - quote1) END;
  IF movement + 1e-9 < 0.07 OR NEW.score IS DISTINCT FROM round(least(100, round(movement, 9) * 1000))::smallint THEN
    RAISE EXCEPTION 'terminal_signal_rule_mismatch' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$guard$;

REVOKE ALL ON FUNCTION public.guard_terminal_initial_signal() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_terminal_initial_signal() TO service_role;
CREATE TRIGGER terminal_initial_signals_insert BEFORE INSERT ON public.terminal_initial_signals
  FOR EACH ROW EXECUTE FUNCTION public.guard_terminal_initial_signal();
CREATE TRIGGER terminal_initial_signals_no_update_delete BEFORE UPDATE OR DELETE ON public.terminal_initial_signals
  FOR EACH ROW EXECUTE FUNCTION public.wallet_prevent_mutation();
CREATE TRIGGER terminal_initial_signals_no_truncate BEFORE TRUNCATE ON public.terminal_initial_signals
  FOR EACH STATEMENT EXECUTE FUNCTION public.wallet_prevent_truncate();

-- Revoke service defaults too: its only table privileges are INSERT and SELECT.
REVOKE ALL ON TABLE public.terminal_initial_signals FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.terminal_initial_signals TO authenticated;
GRANT SELECT, INSERT ON TABLE public.terminal_initial_signals TO service_role;
ALTER TABLE public.terminal_initial_signals ENABLE ROW LEVEL SECURITY;
CREATE POLICY terminal_initial_signals_admin_read ON public.terminal_initial_signals
  FOR SELECT TO authenticated USING ((SELECT public.has_role(auth.uid(), 'admin')));

COMMIT;
NOTIFY pgrst, 'reload schema';
