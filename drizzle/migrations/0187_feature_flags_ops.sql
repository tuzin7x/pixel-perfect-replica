-- 7x NEXT seção 15 (owner, 2026-11-23): additive only. Module switches with an audit trail, the emergency lock
-- for real operations (stays locked: no executor exists, REAL_TRADING_ENABLED = false) and a read-only usage view.
-- Rollback: DROP TABLE public.feature_flags; DROP FUNCTION public.ops_table_usage(); restore the old audit CHECK.
BEGIN;
CREATE TABLE IF NOT EXISTS public.feature_flags (
  key text PRIMARY KEY CHECK (key IN ('integrity_recorder', 'integrity_paper', 'copytrade_sim', 'alerts', 'real_trading')),
  enabled boolean NOT NULL,
  note text NOT NULL DEFAULT '',
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Real operations can never be switched on from the app.
  CONSTRAINT feature_flags_real_trading_locked CHECK (key <> 'real_trading' OR enabled = false)
);
INSERT INTO public.feature_flags (key, enabled, note) VALUES
  ('integrity_recorder', true, 'Grava as verificações do monitor de integridade'),
  ('integrity_paper', true, 'Grava as entradas simuladas integrity-paper-v1'),
  ('copytrade_sim', true, 'Simulação de copytrade em Operações'),
  ('alerts', true, 'Central de alertas'),
  ('real_trading', false, 'Ordens reais: travado (Polymarket close-only no Brasil; executor inexistente)')
ON CONFLICT (key) DO NOTHING;
REVOKE ALL ON TABLE public.feature_flags FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.feature_flags TO authenticated;
GRANT SELECT, UPDATE ON TABLE public.feature_flags TO service_role;
ALTER TABLE public.feature_flags ENABLE ROW LEVEL SECURITY;
CREATE POLICY feature_flags_admin_read ON public.feature_flags
  FOR SELECT TO authenticated USING ((SELECT public.has_role(auth.uid(), 'admin')));

ALTER TABLE public.operations_audit_log DROP CONSTRAINT IF EXISTS operations_audit_log_action_check;
ALTER TABLE public.operations_audit_log ADD CONSTRAINT operations_audit_log_action_check
  CHECK (action IN ('settings_saved', 'wallet_followed', 'flag_changed', 'emergency_stop', 'reprocess_run'));

-- Sizes of the main tables (bytes and estimated rows). Service role only.
CREATE OR REPLACE FUNCTION public.ops_table_usage()
RETURNS TABLE (table_name text, total_bytes bigint, est_rows bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_catalog AS $$
  SELECT c.relname::text, pg_total_relation_size(c.oid), GREATEST(c.reltuples, 0)::bigint
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r'
  ORDER BY pg_total_relation_size(c.oid) DESC LIMIT 15;
$$;
REVOKE ALL ON FUNCTION public.ops_table_usage() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_table_usage() TO service_role;
COMMIT;
NOTIFY pgrst, 'reload schema';
