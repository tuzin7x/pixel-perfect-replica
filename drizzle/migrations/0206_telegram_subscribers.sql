-- 0206 (owner, 2026-11-25): the Telegram bot answers everyone who linked an approved site account (Ajustes ›
-- Telegram, a signed link valid 30 min), not only the owner's chat. One row per Telegram chat; "/sair" turns it off.
-- Written only by the server (service role); admins read. Rollback: DROP TABLE public.telegram_subscribers.
BEGIN;
CREATE TABLE IF NOT EXISTS public.telegram_subscribers (
  chat_id text PRIMARY KEY CHECK (chat_id ~ '^-?[0-9]{1,20}$'),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  linked_at timestamptz NOT NULL DEFAULT now(),
  active boolean NOT NULL DEFAULT true
);
CREATE INDEX IF NOT EXISTS telegram_subscribers_user_idx ON public.telegram_subscribers (user_id);
REVOKE ALL ON TABLE public.telegram_subscribers FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.telegram_subscribers TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.telegram_subscribers TO service_role;
ALTER TABLE public.telegram_subscribers ENABLE ROW LEVEL SECURITY;
CREATE POLICY telegram_subscribers_admin_read ON public.telegram_subscribers FOR SELECT TO authenticated USING ((SELECT public.has_role(auth.uid(), 'admin')));
COMMIT;
NOTIFY pgrst, 'reload schema';
