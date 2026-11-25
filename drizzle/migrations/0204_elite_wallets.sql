-- 0204 (owner, 2026-11-25): elite wallets are chosen by hand by the owner, never by the bot. The list marks them with a
-- crown everywhere and drives "dinheiro esperto" (elite_entries), the Windows notices and the fix index reducer.
-- Same shape as suspicious_wallets: written only by the server (service role) after an owner check; admins read.
-- Rollback: DROP TABLE public.elite_wallets.
BEGIN;
CREATE TABLE IF NOT EXISTS public.elite_wallets (
  address text PRIMARY KEY CHECK (address ~ '^0x[0-9a-f]{40}$'),
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 300),
  marked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON TABLE public.elite_wallets FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.elite_wallets TO authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.elite_wallets TO service_role;
ALTER TABLE public.elite_wallets ENABLE ROW LEVEL SECURITY;
CREATE POLICY elite_wallets_admin_read ON public.elite_wallets FOR SELECT TO authenticated USING ((SELECT public.has_role(auth.uid(), 'admin')));
COMMIT;
NOTIFY pgrst, 'reload schema';
