-- 7x NEXT (dona, 2026-11-23, opção B): every user may keep a browser-encrypted wallet vault and copy wallets from
-- their own browser. Additive. The server stores ONLY ciphertext (AES-256-GCM, key derived from a password only
-- the user knows); it cannot open it. Orders are signed and sent from the user's own browser (Polymarket's country
-- rule applies to each user). Rollback: DROP TABLE user_real_orders, user_copy_settings, user_wallet_vaults.
BEGIN;
CREATE TABLE IF NOT EXISTS public.user_wallet_vaults (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  signer_address text NOT NULL CHECK (signer_address ~ '^0x[0-9a-f]{40}$'),
  funder_address text NOT NULL CHECK (funder_address ~ '^0x[0-9a-f]{40}$'),
  signature_type smallint NOT NULL DEFAULT 1 CHECK (signature_type IN (0, 1, 2)),
  ciphertext text NOT NULL CHECK (length(ciphertext) BETWEEN 40 AND 400),
  iv text NOT NULL CHECK (length(iv) BETWEEN 8 AND 40),
  salt text NOT NULL CHECK (length(salt) BETWEEN 8 AND 40),
  iterations integer NOT NULL CHECK (iterations >= 100000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.user_copy_settings (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  follows text[] NOT NULL DEFAULT '{}' CHECK (cardinality(follows) <= 50),
  max_order_cents integer NOT NULL DEFAULT 1000 CHECK (max_order_cents BETWEEN 100 AND 100000),
  max_day_cents integer NOT NULL DEFAULT 5000 CHECK (max_day_cents BETWEEN 100 AND 1000000),
  max_price numeric NOT NULL DEFAULT 0.90 CHECK (max_price > 0 AND max_price < 1),
  max_signal_age_s integer NOT NULL DEFAULT 600 CHECK (max_signal_age_s BETWEEN 30 AND 86400),
  min_source_usd integer NOT NULL DEFAULT 1000 CHECK (min_source_usd >= 1),
  max_drift numeric NOT NULL DEFAULT 0.03 CHECK (max_drift >= 0 AND max_drift < 1),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.user_real_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL,
  source text NOT NULL CHECK (source IN ('manual', 'copytrade')),
  source_ref text,
  condition_id text,
  token_id text NOT NULL,
  outcome text,
  side text NOT NULL CHECK (side IN ('BUY', 'SELL')),
  limit_price numeric NOT NULL CHECK (limit_price > 0 AND limit_price < 1),
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  status text NOT NULL CHECK (status IN ('detected', 'discarded', 'submitted', 'partially_filled', 'filled', 'rejected', 'cancelled', 'failed')),
  reason text,
  clob_order_id text,
  response jsonb,
  geoblock jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS user_real_orders_user_created ON public.user_real_orders (user_id, created_at DESC);
CREATE TRIGGER user_real_orders_no_delete BEFORE DELETE ON public.user_real_orders
  FOR EACH ROW EXECUTE FUNCTION public.wallet_prevent_mutation();

REVOKE ALL ON TABLE public.user_wallet_vaults, public.user_copy_settings, public.user_real_orders FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.user_wallet_vaults, public.user_copy_settings, public.user_real_orders TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_wallet_vaults TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.user_copy_settings, public.user_real_orders TO service_role;
ALTER TABLE public.user_wallet_vaults ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_copy_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_real_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY user_wallet_vaults_own ON public.user_wallet_vaults FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY user_copy_settings_own ON public.user_copy_settings FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY user_real_orders_own ON public.user_real_orders FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
COMMIT;
NOTIFY pgrst, 'reload schema';
