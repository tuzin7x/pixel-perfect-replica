-- Wallet Tracking Tables (Etapa 2B.3)
-- Append-only tables for wallet trades, alerts, and analytics.
-- R20-R22: Ledger guards are DB triggers that mirror the TS rules.
-- R24: Polymarket is a reference price only (blocked in Brazil).

-- ===== Wallet Addresses =====
CREATE TABLE IF NOT EXISTS public.wallet_addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  address text NOT NULL UNIQUE, -- 0x + 40 hex chars (lowercase normalized)
  alias text, -- User-friendly label
  source text NOT NULL CHECK (source IN ('manual', 'automatic', 'discovered')),
  first_observed_at timestamptz NOT NULL DEFAULT now(),
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  is_watched boolean NOT NULL DEFAULT false, -- In manual watchlist
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wallet_addresses_source_idx ON public.wallet_addresses (source);
CREATE INDEX wallet_addresses_watched_idx ON public.wallet_addresses (is_watched);
CREATE INDEX wallet_addresses_last_activity_idx ON public.wallet_addresses (last_activity_at DESC);

-- ===== Wallet Trades =====
-- R20-R22: wallet_id uses ON DELETE SET NULL to preserve trade history
CREATE TABLE IF NOT EXISTS public.wallet_trades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_id uuid NULL REFERENCES public.wallet_addresses(id) ON DELETE SET NULL,
  condition_id text NOT NULL, -- Polymarket condition ID
  transaction_hash text NOT NULL,
  side text NOT NULL CHECK (side IN ('BUY', 'SELL')),
  outcome text NOT NULL,
  outcome_index integer NOT NULL CHECK (outcome_index >= 0),
  size numeric NOT NULL CHECK (size > 0),
  price numeric NOT NULL CHECK (price > 0),
  value_usd numeric GENERATED ALWAYS AS (size * price) STORED,
  timestamp timestamptz NOT NULL, -- Trade timestamp from API
  received_at timestamptz NOT NULL DEFAULT now(), -- When we observed it
  observed_latency_ms integer,
  fee text, -- Optional
  token_id text, -- Optional, can be decimal or bytes32 hex
  block_number bigint, -- Optional
  log_index integer, -- Optional
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wallet_trades_wallet_idx ON public.wallet_trades (wallet_id);
CREATE INDEX wallet_trades_condition_idx ON public.wallet_trades (condition_id);
CREATE INDEX wallet_trades_timestamp_idx ON public.wallet_trades (timestamp DESC);
CREATE INDEX wallet_trades_received_idx ON public.wallet_trades (received_at DESC);
CREATE INDEX wallet_trades_hash_idx ON public.wallet_trades (transaction_hash);
CREATE UNIQUE INDEX wallet_trades_unique_idx ON public.wallet_trades (transaction_hash, condition_id, outcome_index);

-- ===== Wallet Positions (Reconstructed from trades) =====
-- R20-R22: wallet_id uses ON DELETE SET NULL to preserve position history
CREATE TABLE IF NOT EXISTS public.wallet_positions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_id uuid NULL REFERENCES public.wallet_addresses(id) ON DELETE SET NULL,
  condition_id text NOT NULL,
  token_id text NOT NULL,
  outcome text NOT NULL,
  outcome_index integer NOT NULL CHECK (outcome_index >= 0),
  size numeric NOT NULL DEFAULT 0, -- Current position size
  avg_price numeric, -- Average price of all buys
  entry_size numeric, -- Size when first entered
  entry_price numeric, -- Price when first entered
  realized_pnl numeric DEFAULT 0,
  unrealized_pnl numeric DEFAULT 0,
  first_trade_at timestamptz NOT NULL,
  last_update_at timestamptz NOT NULL DEFAULT now(),
  position_status text NOT NULL CHECK (position_status IN ('open', 'closed', 'partial')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wallet_positions_wallet_idx ON public.wallet_positions (wallet_id);
CREATE INDEX wallet_positions_condition_idx ON public.wallet_positions (condition_id);
CREATE UNIQUE INDEX wallet_positions_unique_idx ON public.wallet_positions (condition_id, token_id, outcome);

-- ===== Wallet Analytics =====
-- R20-R22: wallet_id uses ON DELETE SET NULL to preserve analytics history
CREATE TABLE IF NOT EXISTS public.wallet_analytics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_id uuid NULL REFERENCES public.wallet_addresses(id) ON DELETE SET NULL,
  total_trades integer NOT NULL DEFAULT 0,
  total_buys integer NOT NULL DEFAULT 0,
  total_sells integer NOT NULL DEFAULT 0,
  total_buy_volume numeric DEFAULT 0,
  total_sell_volume numeric DEFAULT 0,
  realized_pnl numeric DEFAULT 0,
  unrealized_pnl numeric DEFAULT 0,
  win_rate numeric CHECK (win_rate >= 0 AND win_rate <= 1),
  avg_return numeric,
  sharpe_ratio numeric,
  max_drawdown numeric,
  last_calculated_at timestamptz NOT NULL DEFAULT now(),
  calculated_for_market text, -- condition_id if market-specific
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wallet_analytics_wallet_idx ON public.wallet_analytics (wallet_id);

-- ===== Match Market Links =====
-- CASCADE is correct here: deleting a match removes its market links
CREATE TABLE IF NOT EXISTS public.match_market_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  condition_id text NOT NULL, -- Polymarket condition ID
  outcome_0_condition text NOT NULL, -- Condition ID for outcome 0 (Yes/Team1)
  outcome_1_condition text NOT NULL, -- Condition ID for outcome 1 (No/Team2)
  market_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, condition_id)
);
CREATE INDEX match_market_links_match_idx ON public.match_market_links (match_id);
CREATE INDEX match_market_links_condition_idx ON public.match_market_links (condition_id);

-- ===== Trade Anomalies =====
-- wallet_id and match_id use ON DELETE SET NULL for history preservation
CREATE TABLE IF NOT EXISTS public.trade_anomalies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_id uuid NULL REFERENCES public.wallet_addresses(id) ON DELETE SET NULL,
  match_id uuid NULL REFERENCES public.matches(id) ON DELETE SET NULL,
  condition_id text NOT NULL,
  anomaly_type text NOT NULL CHECK (anomaly_type IN ('large_trade', 'repeated_activity', 'position_change', 'price_deviation', 'timing_suspicion')),
  score numeric NOT NULL CHECK (score >= 0 AND score <= 100), -- Anomaly score 0-100
  details jsonb NOT NULL, -- Detailed evidence
  detected_at timestamptz NOT NULL DEFAULT now(),
  resolved boolean NOT NULL DEFAULT false,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX trade_anomalies_wallet_idx ON public.trade_anomalies (wallet_id);
CREATE INDEX trade_anomalies_match_idx ON public.trade_anomalies (match_id);
CREATE INDEX trade_anomalies_type_idx ON public.trade_anomalies (anomaly_type, score DESC);
CREATE INDEX trade_anomalies_unresolved_idx ON public.trade_anomalies (resolved, detected_at DESC);

-- ===== Anomaly Scores (per match) =====
-- CASCADE is correct here: deleting a match removes its anomaly scores
CREATE TABLE IF NOT EXISTS public.match_anomaly_scores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  score numeric NOT NULL CHECK (score >= 0 AND score <= 100),
  anomaly_types text[] NOT NULL, -- Which anomaly types contributed
  trade_count integer NOT NULL DEFAULT 0, -- Number of relevant trades
  wallet_count integer NOT NULL DEFAULT 0, -- Number of involved wallets
  data_quality numeric CHECK (data_quality >= 0 AND data_quality <= 1), -- 0-1 scale
  calculated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id)
);
CREATE INDEX match_anomaly_scores_match_idx ON public.match_anomaly_scores (match_id, score DESC);
CREATE INDEX match_anomaly_scores_score_idx ON public.match_anomaly_scores (score DESC);

-- ===== Wallet Activity Timeline =====
-- wallet_id uses ON DELETE SET NULL for history preservation
CREATE TABLE IF NOT EXISTS public.wallet_activity_timeline (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_id uuid NULL REFERENCES public.wallet_addresses(id) ON DELETE SET NULL,
  activity_type text NOT NULL CHECK (activity_type IN ('trade', 'position_change', 'alert', 'discovery')),
  trade_id uuid NULL REFERENCES public.wallet_trades(id) ON DELETE SET NULL,
  match_id uuid NULL REFERENCES public.matches(id) ON DELETE SET NULL,
  condition_id text,
  outcome text,
  value numeric,
  value_usd numeric,
  description text,
  evidence jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wallet_activity_timeline_wallet_idx ON public.wallet_activity_timeline (wallet_id);
CREATE INDEX wallet_activity_timeline_created_idx ON public.wallet_activity_timeline (created_at DESC);
CREATE INDEX wallet_activity_timeline_type_idx ON public.wallet_activity_timeline (activity_type);

-- ===== Append-only guards =====
-- R20: All these tables are append-only, no DELETE/TRUNCATE

-- Function to prevent updates/deletes
CREATE OR REPLACE FUNCTION public.prevent_wallet_updates()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  RAISE EXCEPTION 'wallet_tracking_immutable' USING ERRCODE = 'check_violation';
  RETURN NULL;
END; $$;

-- Function to prevent truncate
CREATE OR REPLACE FUNCTION public.prevent_wallet_truncate()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  RAISE EXCEPTION 'wallet_tracking_truncate_forbidden' USING ERRCODE = 'check_violation';
  RETURN NULL;
END; $$;

-- Apply guards to all wallet tables
DO $$
DECLARE
  t text;
  tablename text;
BEGIN
  FOR t IN ARRAY ARRAY['wallet_addresses', 'wallet_trades', 'wallet_positions', 'wallet_analytics',
                         'match_market_links', 'trade_anomalies', 'match_anomaly_scores', 'wallet_activity_timeline']
  LOOP
    tablename := 'wallet_' || split_part(t, 'wallet_', 2) || '_guard';
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', tablename, t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.prevent_wallet_updates()', tablename, t);
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', 'wallet_' || split_part(t, 'wallet_', 2) || '_no_truncate', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.prevent_wallet_truncate()',
                   'wallet_' || split_part(t, 'wallet_', 2) || '_no_truncate', t);
  END LOOP;
END $$;

-- ===== RLS (Row Level Security) =====
-- R11: Least privilege - signed-in users read, service_role writes only
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['wallet_addresses', 'wallet_trades', 'wallet_positions', 'wallet_analytics',
                            'match_market_links', 'trade_anomalies', 'match_anomaly_scores', 'wallet_activity_timeline']
  LOOP
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('GRANT INSERT ON public.%I TO authenticated', t);
    EXECUTE format('GRANT INSERT ON public.%I TO service_role', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY "Signed-in read" ON public.%I FOR SELECT TO authenticated USING (true)', t);
    EXECUTE format('CREATE POLICY "Authenticated insert" ON public.%I FOR INSERT TO authenticated WITH CHECK (true)', t);
    EXECUTE format('CREATE POLICY "Service role full" ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;

-- ===== Wallet Sync Runs =====
-- Audit log for wallet sync operations
CREATE TABLE IF NOT EXISTS public.wallet_sync_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_started_at timestamptz NOT NULL,
  run_completed_at timestamptz NOT NULL,
  duration_ms integer NOT NULL,
  wallets_processed integer NOT NULL DEFAULT 0,
  trades_inserted integer NOT NULL DEFAULT 0,
  trades_skipped integer NOT NULL DEFAULT 0,
  error_count integer NOT NULL DEFAULT 0,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wallet_sync_runs_started_idx ON public.wallet_sync_runs (run_started_at DESC);
CREATE INDEX wallet_sync_runs_duration_idx ON public.wallet_sync_runs (duration_ms DESC);

-- ===== Indexes for anomaly radar =====
CREATE INDEX CONCURRENTLY IF NOT EXISTS match_anomaly_scores_anomaly_idx
  ON public.match_anomaly_scores (score DESC, data_quality DESC);

NOTIFY pgrst, 'reload schema';