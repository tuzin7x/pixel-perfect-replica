-- 7x Intelligence V2 | Migration 0180 | corrected candidate
-- Prepared from the user-provided 0180_wallet_tracking.sql (21 Nov 2026).
-- IMPORTANT: requires a PostgreSQL staging execution before production use.
-- Never paste this alongside the previous migration; use ONLY one reviewed version.
-- New tables only. Intentionally fails if a target table already exists.
-- One transaction: any SQL error rolls back this migration's DDL.

BEGIN;

-- Fail closed if production does not have the expected original match schema.
DO $preflight$
DECLARE
  t text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'matches'
      AND column_name = 'id' AND udt_name = 'uuid'
  ) THEN
    RAISE EXCEPTION '0180 prerequisite failed: public.matches(id uuid) was not found';
  END IF;
  FOREACH t IN ARRAY ARRAY[
    'wallet_addresses', 'wallet_trades', 'wallet_positions',
    'wallet_analytics', 'match_market_links', 'trade_anomalies',
    'match_anomaly_scores', 'wallet_activity_timeline', 'wallet_sync_runs'
  ] LOOP
    IF to_regclass(format('public.%I', t)) IS NOT NULL THEN
      RAISE EXCEPTION '0180 abort: public.% already exists; inspect before proceeding', t;
    END IF;
  END LOOP;
END
$preflight$;

-- Wallet identities
CREATE TABLE public.wallet_addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  address text NOT NULL UNIQUE CHECK (address ~ '^0x[0-9a-f]{40}$'),
  alias text,
  source text NOT NULL CHECK (source IN ('manual', 'automatic', 'discovered')),
  first_observed_at timestamptz NOT NULL DEFAULT now(),
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  is_watched boolean NOT NULL DEFAULT false,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wallet_addresses_source_idx ON public.wallet_addresses(source);
CREATE INDEX wallet_addresses_watched_idx ON public.wallet_addresses(is_watched);
CREATE INDEX wallet_addresses_last_activity_idx ON public.wallet_addresses(last_activity_at DESC);

-- Immutable public trades. A transaction hash alone is NOT a unique fill ID.
-- This fingerprint is an interim idempotency guard; events with truly identical
-- values in one transaction cannot be distinguished without a provider event ID.
CREATE TABLE public.wallet_trades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_id uuid REFERENCES public.wallet_addresses(id) ON DELETE RESTRICT,
  condition_id text NOT NULL,
  transaction_hash text NOT NULL,
  side text NOT NULL CHECK (side IN ('BUY', 'SELL')),
  outcome text NOT NULL,
  outcome_index integer NOT NULL CHECK (outcome_index >= 0),
  size numeric NOT NULL CHECK (size > 0),
  price numeric NOT NULL CHECK (price > 0),
  value_usd numeric GENERATED ALWAYS AS (size * price) STORED,
  "timestamp" timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  observed_latency_ms bigint,
  fee text,
  token_id text,
  block_number bigint,
  log_index integer,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wallet_trades_wallet_idx ON public.wallet_trades(wallet_id);
CREATE INDEX wallet_trades_condition_idx ON public.wallet_trades(condition_id);
CREATE INDEX wallet_trades_timestamp_idx ON public.wallet_trades("timestamp" DESC);
CREATE INDEX wallet_trades_received_idx ON public.wallet_trades(received_at DESC);
CREATE INDEX wallet_trades_hash_idx ON public.wallet_trades(transaction_hash);
CREATE UNIQUE INDEX wallet_trades_unique_idx ON public.wallet_trades (
  transaction_hash, condition_id, wallet_id, (COALESCE(token_id, '')),
  side, outcome_index, size, price, "timestamp", (COALESCE(log_index, -1))
) NULLS NOT DISTINCT;

-- Reconstructed positions. Unique identity includes the wallet.
CREATE TABLE public.wallet_positions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_id uuid REFERENCES public.wallet_addresses(id) ON DELETE RESTRICT,
  condition_id text NOT NULL,
  token_id text NOT NULL,
  outcome text NOT NULL,
  outcome_index integer NOT NULL CHECK (outcome_index >= 0),
  size numeric NOT NULL DEFAULT 0,
  avg_price numeric,
  entry_size numeric,
  entry_price numeric,
  realized_pnl numeric DEFAULT 0,
  unrealized_pnl numeric DEFAULT 0,
  first_trade_at timestamptz NOT NULL,
  last_update_at timestamptz NOT NULL DEFAULT now(),
  position_status text NOT NULL CHECK (position_status IN ('open', 'closed', 'partial')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wallet_positions_wallet_idx ON public.wallet_positions(wallet_id);
CREATE INDEX wallet_positions_condition_idx ON public.wallet_positions(condition_id);
CREATE UNIQUE INDEX wallet_positions_unique_idx
  ON public.wallet_positions(wallet_id, condition_id, token_id, outcome)
  NULLS NOT DISTINCT;

CREATE TABLE public.wallet_analytics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_id uuid REFERENCES public.wallet_addresses(id) ON DELETE RESTRICT,
  total_trades integer NOT NULL DEFAULT 0,
  total_buys integer NOT NULL DEFAULT 0,
  total_sells integer NOT NULL DEFAULT 0,
  total_buy_volume numeric DEFAULT 0,
  total_sell_volume numeric DEFAULT 0,
  realized_pnl numeric DEFAULT 0,
  unrealized_pnl numeric DEFAULT 0,
  win_rate numeric CHECK (win_rate BETWEEN 0 AND 1),
  avg_return numeric,
  sharpe_ratio numeric,
  max_drawdown numeric,
  last_calculated_at timestamptz NOT NULL DEFAULT now(),
  calculated_for_market text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wallet_analytics_wallet_idx ON public.wallet_analytics(wallet_id);

-- Keep match rows intact: deleting a parent match is RESTRICTED while linked.
CREATE TABLE public.match_market_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE RESTRICT,
  condition_id text NOT NULL,
  outcome_0_condition text NOT NULL,
  outcome_1_condition text NOT NULL,
  market_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, condition_id)
);
CREATE INDEX match_market_links_match_idx ON public.match_market_links(match_id);
CREATE INDEX match_market_links_condition_idx ON public.match_market_links(condition_id);

CREATE TABLE public.trade_anomalies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_id uuid REFERENCES public.wallet_addresses(id) ON DELETE RESTRICT,
  match_id uuid REFERENCES public.matches(id) ON DELETE RESTRICT,
  condition_id text NOT NULL,
  anomaly_type text NOT NULL CHECK (anomaly_type IN
    ('large_trade', 'repeated_activity', 'position_change', 'price_deviation', 'timing_suspicion')),
  score numeric NOT NULL CHECK (score BETWEEN 0 AND 100),
  details jsonb NOT NULL,
  detected_at timestamptz NOT NULL DEFAULT now(),
  resolved boolean NOT NULL DEFAULT false,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX trade_anomalies_wallet_idx ON public.trade_anomalies(wallet_id);
CREATE INDEX trade_anomalies_match_idx ON public.trade_anomalies(match_id);
CREATE INDEX trade_anomalies_type_idx ON public.trade_anomalies(anomaly_type, score DESC);
CREATE INDEX trade_anomalies_unresolved_idx ON public.trade_anomalies(resolved, detected_at DESC);

CREATE TABLE public.match_anomaly_scores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE RESTRICT,
  score numeric NOT NULL CHECK (score BETWEEN 0 AND 100),
  anomaly_types text[] NOT NULL,
  trade_count integer NOT NULL DEFAULT 0,
  wallet_count integer NOT NULL DEFAULT 0,
  data_quality numeric CHECK (data_quality BETWEEN 0 AND 1),
  calculated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(match_id)
);
CREATE INDEX match_anomaly_scores_match_idx ON public.match_anomaly_scores(match_id, score DESC);
CREATE INDEX match_anomaly_scores_score_idx ON public.match_anomaly_scores(score DESC);
CREATE INDEX match_anomaly_scores_anomaly_idx
  ON public.match_anomaly_scores(score DESC, data_quality DESC);

-- Immutable activity timeline; additional values cover legitimate audit events.
CREATE TABLE public.wallet_activity_timeline (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_id uuid REFERENCES public.wallet_addresses(id) ON DELETE RESTRICT,
  activity_type text NOT NULL CHECK (activity_type IN (
    'trade','position_change','alert','discovery',
    'address_update','analytics_update','sync_update','link_update','score_update'
  )),
  trade_id uuid REFERENCES public.wallet_trades(id) ON DELETE RESTRICT,
  match_id uuid REFERENCES public.matches(id) ON DELETE RESTRICT,
  condition_id text,
  outcome text,
  value numeric,
  value_usd numeric,
  description text,
  evidence jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wallet_activity_timeline_wallet_idx ON public.wallet_activity_timeline(wallet_id);
CREATE INDEX wallet_activity_timeline_created_idx ON public.wallet_activity_timeline(created_at DESC);
CREATE INDEX wallet_activity_timeline_type_idx ON public.wallet_activity_timeline(activity_type);

-- Support in-progress runs, which are completed by a later UPDATE.
CREATE TABLE public.wallet_sync_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_started_at timestamptz NOT NULL,
  run_completed_at timestamptz,
  duration_ms bigint,
  wallets_processed integer NOT NULL DEFAULT 0,
  trades_inserted integer NOT NULL DEFAULT 0,
  trades_skipped integer NOT NULL DEFAULT 0,
  error_count integer NOT NULL DEFAULT 0,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (run_completed_at IS NULL OR run_completed_at >= run_started_at)
);
CREATE INDEX wallet_sync_runs_started_idx ON public.wallet_sync_runs(run_started_at DESC);
CREATE INDEX wallet_sync_runs_duration_idx ON public.wallet_sync_runs(duration_ms DESC);

-- Immutable ledger guards. This function is intentionally a trigger function.
CREATE FUNCTION public.wallet_prevent_mutation()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $fn$
BEGIN
  RAISE EXCEPTION 'wallet_ledger_immutable: %.%', TG_TABLE_SCHEMA, TG_TABLE_NAME
    USING ERRCODE = '23514';
END
$fn$;

CREATE FUNCTION public.wallet_prevent_truncate()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $fn$
BEGIN
  RAISE EXCEPTION 'wallet_tracking_truncate_forbidden: %.%', TG_TABLE_SCHEMA, TG_TABLE_NAME
    USING ERRCODE = '23514';
END
$fn$;

-- Before-update guard: preserve immutable identity columns, allow financial losses.
CREATE FUNCTION public.wallet_guard_update()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $fn$
BEGIN
  IF OLD.id IS DISTINCT FROM NEW.id OR OLD.created_at IS DISTINCT FROM NEW.created_at THEN
    RAISE EXCEPTION 'wallet_identity_or_creation_immutable' USING ERRCODE = '23514';
  END IF;

  IF TG_TABLE_NAME = 'wallet_addresses' THEN
    IF OLD.address IS DISTINCT FROM NEW.address
      OR OLD.source IS DISTINCT FROM NEW.source
      OR OLD.first_observed_at IS DISTINCT FROM NEW.first_observed_at THEN
      RAISE EXCEPTION 'wallet_address_identity_immutable' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'wallet_positions' THEN
    IF OLD.wallet_id IS DISTINCT FROM NEW.wallet_id
      OR OLD.condition_id IS DISTINCT FROM NEW.condition_id
      OR OLD.token_id IS DISTINCT FROM NEW.token_id
      OR OLD.outcome IS DISTINCT FROM NEW.outcome
      OR OLD.outcome_index IS DISTINCT FROM NEW.outcome_index
      OR OLD.first_trade_at IS DISTINCT FROM NEW.first_trade_at THEN
      RAISE EXCEPTION 'wallet_position_identity_immutable' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'wallet_analytics' THEN
    IF OLD.wallet_id IS DISTINCT FROM NEW.wallet_id
      OR OLD.calculated_for_market IS DISTINCT FROM NEW.calculated_for_market THEN
      RAISE EXCEPTION 'wallet_analytics_identity_immutable' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'match_market_links' THEN
    IF OLD.match_id IS DISTINCT FROM NEW.match_id THEN
      RAISE EXCEPTION 'match_link_identity_immutable' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'match_anomaly_scores' THEN
    IF OLD.match_id IS DISTINCT FROM NEW.match_id THEN
      RAISE EXCEPTION 'match_score_identity_immutable' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'wallet_sync_runs' THEN
    IF OLD.run_started_at IS DISTINCT FROM NEW.run_started_at THEN
      RAISE EXCEPTION 'sync_start_immutable' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END
$fn$;

-- AFTER UPDATE trigger, never called with PERFORM from a different trigger.
-- Uses JSONB extraction to avoid referencing columns absent from a table.
-- Only audit metadata is stored here; no arbitrary sensitive snapshots.
CREATE FUNCTION public.wallet_log_update()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $fn$
DECLARE
  v_wallet_id uuid;
  v_match_id uuid;
  v_activity_type text;
BEGIN
  IF TG_TABLE_NAME = 'wallet_addresses' THEN
    v_wallet_id := NEW.id;
    v_activity_type := 'address_update';
  ELSIF TG_TABLE_NAME = 'wallet_positions' THEN
    v_activity_type := 'position_change';
  ELSIF TG_TABLE_NAME = 'wallet_analytics' THEN
    v_activity_type := 'analytics_update';
  ELSIF TG_TABLE_NAME = 'wallet_sync_runs' THEN
    v_activity_type := 'sync_update';
  ELSIF TG_TABLE_NAME = 'match_market_links' THEN
    v_activity_type := 'link_update';
  ELSIF TG_TABLE_NAME = 'match_anomaly_scores' THEN
    v_activity_type := 'score_update';
  ELSE
    RAISE EXCEPTION 'unsupported wallet audit table %', TG_TABLE_NAME;
  END IF;

  IF TG_TABLE_NAME <> 'wallet_addresses' THEN
    v_wallet_id := NULLIF(to_jsonb(NEW)->>'wallet_id', '')::uuid;
  END IF;
  v_match_id := NULLIF(to_jsonb(NEW)->>'match_id', '')::uuid;

  INSERT INTO public.wallet_activity_timeline
    (wallet_id, activity_type, match_id, description, evidence)
  VALUES
    (v_wallet_id, v_activity_type, v_match_id,
     format('%s updated', TG_TABLE_NAME),
     jsonb_build_object('table', TG_TABLE_NAME, 'row_id', NEW.id,
                        'changed_at', clock_timestamp()));
  RETURN NEW;
END
$fn$;

-- All nine tables reject TRUNCATE. All nine reject DELETE.
DO $triggers$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'wallet_addresses', 'wallet_trades', 'wallet_positions', 'wallet_analytics',
    'match_market_links', 'trade_anomalies', 'match_anomaly_scores',
    'wallet_activity_timeline', 'wallet_sync_runs'
  ] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.wallet_prevent_truncate()',
      t || '_no_truncate', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.wallet_prevent_mutation()',
      t || '_no_delete', t);
  END LOOP;
END
$triggers$;

CREATE TRIGGER wallet_trades_no_update BEFORE UPDATE ON public.wallet_trades
  FOR EACH ROW EXECUTE FUNCTION public.wallet_prevent_mutation();
CREATE TRIGGER trade_anomalies_no_update BEFORE UPDATE ON public.trade_anomalies
  FOR EACH ROW EXECUTE FUNCTION public.wallet_prevent_mutation();
CREATE TRIGGER wallet_timeline_no_update BEFORE UPDATE ON public.wallet_activity_timeline
  FOR EACH ROW EXECUTE FUNCTION public.wallet_prevent_mutation();

DO $update_triggers$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'wallet_addresses', 'wallet_positions', 'wallet_analytics',
    'match_market_links', 'match_anomaly_scores', 'wallet_sync_runs'
  ] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.wallet_guard_update()',
      t || '_guard_update', t);
    EXECUTE format('CREATE TRIGGER %I AFTER UPDATE ON public.%I FOR EACH ROW WHEN (OLD.* IS DISTINCT FROM NEW.*) EXECUTE FUNCTION public.wallet_log_update()',
      t || '_audit_update', t);
  END LOOP;
END
$update_triggers$;

-- Public REST access: signed-in users may read public tracking data.
-- NOTE: RLS is ROW security, NOT column security. These 8 tables expose
-- their entire rows to authenticated users, as the current UI selects '*'.
-- wallet_sync_runs remains service_role-only (internal operational logs).
-- For a multi-tenant app, tighten read access with membership predicates
-- or dedicated sanitized views, and update the readers before launch.
DO $rls$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'wallet_addresses', 'wallet_trades', 'wallet_positions', 'wallet_analytics',
    'match_market_links', 'trade_anomalies', 'match_anomaly_scores',
    'wallet_activity_timeline', 'wallet_sync_runs'
  ] LOOP
    -- Create Supabase roles if they don't exist (for local testing compatibility)
-- In Supabase, these roles are created automatically
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role;
  END IF;
END
$$;

-- Grant privileges for authenticated users (needed before RLS policy creation)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'wallet_addresses', 'wallet_trades', 'wallet_positions', 'wallet_analytics',
    'match_market_links', 'trade_anomalies', 'match_anomaly_scores',
    'wallet_activity_timeline', 'wallet_sync_runs'
  ] LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)',
      'wallet_service_only_write', t);
    IF t <> 'wallet_sync_runs' THEN
      EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated', t);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (true)',
        'wallet_signed_in_read', t);
    END IF;
  END LOOP;
END
$$;

-- Revoke function execution from public/anon/authenticated
REVOKE ALL ON FUNCTION public.wallet_prevent_mutation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.wallet_prevent_truncate() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.wallet_guard_update() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.wallet_log_update() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wallet_prevent_mutation() TO service_role;
GRANT EXECUTE ON FUNCTION public.wallet_prevent_truncate() TO service_role;
GRANT EXECUTE ON FUNCTION public.wallet_guard_update() TO service_role;
GRANT EXECUTE ON FUNCTION public.wallet_log_update() TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
