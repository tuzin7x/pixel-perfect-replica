-- 7x NEXT (owner, 2026-11-23): additive only. New tables, no change to any existing row, policy or grant.
-- Rollback: DROP the four tables and the two functions below (they hold only data created after this migration).
--  1. integrity_snapshots       append-only: the integrity report AS RECORDED at that moment (no retrospective rewrite).
--  2. integrity_paper_entries   append-only + fill-once result: simulated entries of integrity-paper-v1.
--  3. copytrade_settings        per user, mutable: followed-copy rules and the public Polymarket address (never a key).
--  4. alert_reads               per user: read state of the alert center.
BEGIN;

CREATE TABLE IF NOT EXISTS public.integrity_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id),
  model_version text NOT NULL,
  as_of timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  stage text NOT NULL CHECK (stage IN ('pre_hours', 'pre_minutes', 'live')),
  score smallint NOT NULL CHECK (score BETWEEN 0 AND 100),
  verdict text NOT NULL CHECK (verdict IN ('baixa', 'moderada', 'alta', 'extremamente_alta')),
  focus text CHECK (focus IN ('A', 'B')),
  total_usd numeric NOT NULL DEFAULT 0 CHECK (total_usd >= 0),
  trades_used integer NOT NULL DEFAULT 0,
  coverage numeric,
  signals jsonb NOT NULL DEFAULT '[]'::jsonb,
  sections jsonb NOT NULL DEFAULT '{}'::jsonb,
  source_id text NOT NULL DEFAULT 'polymarket-data-api',
  source_url text NOT NULL DEFAULT 'https://data-api.polymarket.com/v2/trades',
  fetched_at timestamptz NOT NULL,
  UNIQUE (match_id, model_version, as_of)
);
CREATE INDEX IF NOT EXISTS integrity_snapshots_match_time ON public.integrity_snapshots (match_id, as_of DESC);
CREATE INDEX IF NOT EXISTS integrity_snapshots_recent ON public.integrity_snapshots (recorded_at DESC);

CREATE TABLE IF NOT EXISTS public.integrity_paper_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id),
  version text NOT NULL,
  condition_id text NOT NULL CHECK (condition_id ~ '^0x[0-9a-f]{64}$'),
  market_label text NOT NULL,
  side text NOT NULL CHECK (side IN ('A', 'B')),
  team text NOT NULL,
  entered_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  stage text NOT NULL CHECK (stage IN ('pre_hours', 'pre_minutes', 'live')),
  score smallint NOT NULL CHECK (score BETWEEN 0 AND 100),
  price numeric NOT NULL CHECK (price > 0 AND price < 1),
  stake_usd numeric NOT NULL CHECK (stake_usd > 0),
  close_price numeric CHECK (close_price IS NULL OR (close_price > 0 AND close_price < 1)),
  result text NOT NULL DEFAULT 'pending' CHECK (result IN ('pending', 'won', 'lost', 'void')),
  profit_usd numeric,
  settled_at timestamptz,
  source_id text NOT NULL DEFAULT 'polymarket-data-api',
  source_url text NOT NULL DEFAULT 'https://data-api.polymarket.com/v2/trades',
  fetched_at timestamptz NOT NULL,
  UNIQUE (match_id, version)
);

-- Snapshots: never changed or removed.
CREATE TRIGGER integrity_snapshots_no_update_delete BEFORE UPDATE OR DELETE ON public.integrity_snapshots
  FOR EACH ROW EXECUTE FUNCTION public.wallet_prevent_mutation();
CREATE TRIGGER integrity_snapshots_no_truncate BEFORE TRUNCATE ON public.integrity_snapshots
  FOR EACH STATEMENT EXECUTE FUNCTION public.wallet_prevent_truncate();

-- Paper entries: the entry is frozen; only the result columns are filled once, from 'pending'.
CREATE OR REPLACE FUNCTION public.guard_integrity_paper_entry() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $guard$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'integrity_paper_append_only' USING ERRCODE = '23514';
  END IF;
  IF OLD.result <> 'pending' THEN
    RAISE EXCEPTION 'integrity_paper_already_settled' USING ERRCODE = '23514';
  END IF;
  IF (NEW.id, NEW.match_id, NEW.version, NEW.condition_id, NEW.market_label, NEW.side, NEW.team, NEW.entered_at,
      NEW.recorded_at, NEW.stage, NEW.score, NEW.price, NEW.stake_usd, NEW.source_id, NEW.source_url, NEW.fetched_at)
     IS DISTINCT FROM
     (OLD.id, OLD.match_id, OLD.version, OLD.condition_id, OLD.market_label, OLD.side, OLD.team, OLD.entered_at,
      OLD.recorded_at, OLD.stage, OLD.score, OLD.price, OLD.stake_usd, OLD.source_id, OLD.source_url, OLD.fetched_at) THEN
    RAISE EXCEPTION 'integrity_paper_entry_frozen' USING ERRCODE = '23514';
  END IF;
  IF NEW.result = 'pending' OR NEW.settled_at IS NULL
     OR (NEW.result IN ('won', 'lost') AND NEW.profit_usd IS NULL) THEN
    RAISE EXCEPTION 'integrity_paper_invalid_settlement' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$guard$;
REVOKE ALL ON FUNCTION public.guard_integrity_paper_entry() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER integrity_paper_entries_guard BEFORE UPDATE OR DELETE ON public.integrity_paper_entries
  FOR EACH ROW EXECUTE FUNCTION public.guard_integrity_paper_entry();
CREATE TRIGGER integrity_paper_entries_no_truncate BEFORE TRUNCATE ON public.integrity_paper_entries
  FOR EACH STATEMENT EXECUTE FUNCTION public.wallet_prevent_truncate();

CREATE TABLE IF NOT EXISTS public.copytrade_settings (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  polymarket_address text CHECK (polymarket_address IS NULL OR polymarket_address ~ '^0x[0-9a-f]{40}$'),
  rules jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.alert_reads (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  alert_key text NOT NULL CHECK (length(alert_key) BETWEEN 1 AND 200),
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, alert_key)
);

-- Least privilege (R11): only the service role writes; admins read the monitor; each user reads only their own rows.
REVOKE ALL ON TABLE public.integrity_snapshots, public.integrity_paper_entries, public.copytrade_settings, public.alert_reads
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.integrity_snapshots, public.integrity_paper_entries, public.copytrade_settings, public.alert_reads TO authenticated;
GRANT SELECT, INSERT ON TABLE public.integrity_snapshots TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.integrity_paper_entries TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.copytrade_settings, public.alert_reads TO service_role;
ALTER TABLE public.integrity_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.integrity_paper_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.copytrade_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alert_reads ENABLE ROW LEVEL SECURITY;
CREATE POLICY integrity_snapshots_admin_read ON public.integrity_snapshots
  FOR SELECT TO authenticated USING ((SELECT public.has_role(auth.uid(), 'admin')));
CREATE POLICY integrity_paper_entries_admin_read ON public.integrity_paper_entries
  FOR SELECT TO authenticated USING ((SELECT public.has_role(auth.uid(), 'admin')));
CREATE POLICY copytrade_settings_own_read ON public.copytrade_settings
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY alert_reads_own_read ON public.alert_reads
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

COMMIT;
NOTIFY pgrst, 'reload schema';
