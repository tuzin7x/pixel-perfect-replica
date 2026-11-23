-- 7x NEXT (dona, 2026-11-23): "quem está apostando" and notifications when a suspicious wallet enters or leaves a
-- match. Additive. suspicious_wallets = admin-marked list; wallet_match_events = append-only detected entries/exits.
-- Rollback: DROP TABLE public.wallet_match_events, public.suspicious_wallets.
BEGIN;
CREATE TABLE IF NOT EXISTS public.suspicious_wallets (
  address text PRIMARY KEY CHECK (address ~ '^0x[0-9a-f]{40}$'),
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 300),
  marked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.wallet_match_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_key text NOT NULL UNIQUE,
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  wallet text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('entrou', 'aumentou', 'saiu', 'trocou_de_lado')),
  side text NOT NULL CHECK (side IN ('A', 'B')),
  team text,
  market text,
  usd numeric NOT NULL,
  reasons text[] NOT NULL DEFAULT '{}',
  event_at timestamptz NOT NULL,
  detected_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wallet_match_events_detected ON public.wallet_match_events (detected_at DESC);
CREATE TRIGGER wallet_match_events_no_update_delete BEFORE UPDATE OR DELETE ON public.wallet_match_events
  FOR EACH ROW EXECUTE FUNCTION public.wallet_prevent_mutation();
CREATE TRIGGER wallet_match_events_no_truncate BEFORE TRUNCATE ON public.wallet_match_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.wallet_prevent_truncate();
REVOKE ALL ON TABLE public.suspicious_wallets, public.wallet_match_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.suspicious_wallets, public.wallet_match_events TO authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.suspicious_wallets TO service_role;
GRANT SELECT, INSERT ON TABLE public.wallet_match_events TO service_role;
ALTER TABLE public.suspicious_wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_match_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY suspicious_wallets_admin_read ON public.suspicious_wallets FOR SELECT TO authenticated USING ((SELECT public.has_role(auth.uid(), 'admin')));
CREATE POLICY wallet_match_events_admin_read ON public.wallet_match_events FOR SELECT TO authenticated USING ((SELECT public.has_role(auth.uid(), 'admin')));
COMMIT;
NOTIFY pgrst, 'reload schema';
