-- 7x NEXT (owner, 2026-11-23): additive only. Append-only audit of owner actions in Operações
-- (saved address/rules, followed wallets). Rollback: DROP TABLE public.operations_audit_log.
BEGIN;
CREATE TABLE IF NOT EXISTS public.operations_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (action IN ('settings_saved', 'wallet_followed')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS operations_audit_log_user_at ON public.operations_audit_log (user_id, at DESC);
CREATE TRIGGER operations_audit_log_no_update_delete BEFORE UPDATE OR DELETE ON public.operations_audit_log
  FOR EACH ROW EXECUTE FUNCTION public.wallet_prevent_mutation();
CREATE TRIGGER operations_audit_log_no_truncate BEFORE TRUNCATE ON public.operations_audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION public.wallet_prevent_truncate();
REVOKE ALL ON TABLE public.operations_audit_log FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.operations_audit_log TO authenticated;
GRANT SELECT, INSERT ON TABLE public.operations_audit_log TO service_role;
ALTER TABLE public.operations_audit_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY operations_audit_log_admin_read ON public.operations_audit_log
  FOR SELECT TO authenticated USING ((SELECT public.has_role(auth.uid(), 'admin')));
COMMIT;
NOTIFY pgrst, 'reload schema';
