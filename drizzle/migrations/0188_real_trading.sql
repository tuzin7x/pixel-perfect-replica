-- 7x NEXT seções 10-12 (dona, 2026-11-23): ordens reais na conta da própria dona (Colômbia, jurisdição liberada pela
-- Polymarket). Aditiva, exceto por remover a trava CHECK de 0187, que a dona autorizou: o modo real agora depende
-- da chave `real_trading`, dos limites abaixo, do segredo da carteira no servidor e da verificação de país a cada ordem.
-- Rollback: DROP TABLE real_order_events, real_orders, trading_settings; re-add feature_flags_real_trading_locked.
BEGIN;
ALTER TABLE public.feature_flags DROP CONSTRAINT IF EXISTS feature_flags_real_trading_locked;
ALTER TABLE public.feature_flags DROP CONSTRAINT IF EXISTS feature_flags_key_check;
ALTER TABLE public.feature_flags ADD CONSTRAINT feature_flags_key_check
  CHECK (key IN ('integrity_recorder', 'integrity_paper', 'copytrade_sim', 'alerts', 'real_trading', 'copytrade_real'));
INSERT INTO public.feature_flags (key, enabled, note) VALUES
  ('copytrade_real', false, 'Copytrade real automático dentro dos limites')
ON CONFLICT (key) DO NOTHING;
UPDATE public.feature_flags SET note = 'Ordens reais na conta da dona (limites em trading_settings)' WHERE key = 'real_trading';

-- One row: the owner's limits. Money in integer cents.
CREATE TABLE IF NOT EXISTS public.trading_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  max_order_cents integer NOT NULL DEFAULT 1000 CHECK (max_order_cents BETWEEN 100 AND 100000),
  max_day_cents integer NOT NULL DEFAULT 5000 CHECK (max_day_cents BETWEEN 100 AND 1000000),
  max_price numeric NOT NULL DEFAULT 0.90 CHECK (max_price > 0 AND max_price < 1),
  max_signal_age_s integer NOT NULL DEFAULT 600 CHECK (max_signal_age_s BETWEEN 30 AND 86400),
  copy_min_source_usd integer NOT NULL DEFAULT 1000 CHECK (copy_min_source_usd >= 1),
  max_price_drift numeric NOT NULL DEFAULT 0.03 CHECK (max_price_drift >= 0 AND max_price_drift < 1),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.trading_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

-- Every real order attempt, with a persisted idempotency key (no duplicate after retry/refresh/reprocessing).
CREATE TABLE IF NOT EXISTS public.real_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key text NOT NULL UNIQUE,
  source text NOT NULL CHECK (source IN ('manual', 'copytrade')),
  source_ref text,
  requested_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  condition_id text,
  token_id text NOT NULL,
  outcome text,
  side text NOT NULL CHECK (side IN ('BUY', 'SELL')),
  limit_price numeric NOT NULL CHECK (limit_price > 0 AND limit_price < 1),
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  status text NOT NULL CHECK (status IN ('detected', 'eligible', 'discarded', 'submitted', 'partially_filled', 'filled', 'rejected', 'cancelled', 'failed')),
  reason text,
  clob_order_id text,
  filled_size numeric,
  avg_price numeric,
  geoblock jsonb,
  response jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS real_orders_created ON public.real_orders (created_at DESC);

-- Append-only history of every state change.
CREATE TABLE IF NOT EXISTS public.real_order_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.real_orders(id) ON DELETE RESTRICT,
  status text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS real_order_events_order ON public.real_order_events (order_id, at);
CREATE TRIGGER real_order_events_no_update_delete BEFORE UPDATE OR DELETE ON public.real_order_events
  FOR EACH ROW EXECUTE FUNCTION public.wallet_prevent_mutation();
CREATE TRIGGER real_order_events_no_truncate BEFORE TRUNCATE ON public.real_order_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.wallet_prevent_truncate();
-- Orders are never deleted.
CREATE TRIGGER real_orders_no_delete BEFORE DELETE ON public.real_orders
  FOR EACH ROW EXECUTE FUNCTION public.wallet_prevent_mutation();

ALTER TABLE public.operations_audit_log DROP CONSTRAINT IF EXISTS operations_audit_log_action_check;
ALTER TABLE public.operations_audit_log ADD CONSTRAINT operations_audit_log_action_check
  CHECK (action IN ('settings_saved', 'wallet_followed', 'flag_changed', 'emergency_stop', 'reprocess_run', 'limits_changed', 'real_order'));

REVOKE ALL ON TABLE public.trading_settings, public.real_orders, public.real_order_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.trading_settings, public.real_orders, public.real_order_events TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.trading_settings, public.real_orders TO service_role;
GRANT SELECT, INSERT ON TABLE public.real_order_events TO service_role;
ALTER TABLE public.trading_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.real_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.real_order_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY trading_settings_admin_read ON public.trading_settings FOR SELECT TO authenticated USING ((SELECT public.has_role(auth.uid(), 'admin')));
CREATE POLICY real_orders_admin_read ON public.real_orders FOR SELECT TO authenticated USING ((SELECT public.has_role(auth.uid(), 'admin')));
CREATE POLICY real_order_events_admin_read ON public.real_order_events FOR SELECT TO authenticated USING ((SELECT public.has_role(auth.uid(), 'admin')));
COMMIT;
NOTIFY pgrst, 'reload schema';
