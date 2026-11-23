-- 0196 (owner, 2026-11-23): (1) entries of elite wallets (public Polymarket profit) in CS2 markets, detected in real
-- time; (2) simulated entries following the fix index ("Suspeita alta"), US$ 10 each, result read from the official
-- winner. Both append-only (no UPDATE/DELETE/TRUNCATE), admin read, service-role insert. Never a pick or a real order.
BEGIN;
CREATE TABLE IF NOT EXISTS public.elite_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_key text NOT NULL UNIQUE,
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  wallet text NOT NULL CHECK (wallet ~ '^0x[0-9a-f]{40}$'),
  username text,
  pnl numeric,
  rank_pnl integer,
  condition_id text NOT NULL,
  market text,
  outcome text,
  side text CHECK (side IN ('A', 'B')),
  team text,
  usd numeric NOT NULL CHECK (usd > 0),
  price numeric NOT NULL CHECK (price > 0 AND price < 1),
  entered_at timestamptz NOT NULL,
  source_id text NOT NULL DEFAULT 'polymarket-data-api-v2',
  source_url text NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS elite_entries_match_idx ON public.elite_entries (match_id, entered_at DESC);
CREATE INDEX IF NOT EXISTS elite_entries_wallet_idx ON public.elite_entries (wallet, entered_at DESC);
CREATE TRIGGER elite_entries_no_update_delete BEFORE UPDATE OR DELETE ON public.elite_entries FOR EACH ROW EXECUTE FUNCTION public.wallet_prevent_mutation();
CREATE TRIGGER elite_entries_no_truncate BEFORE TRUNCATE ON public.elite_entries FOR EACH STATEMENT EXECUTE FUNCTION public.wallet_prevent_truncate();
REVOKE ALL ON TABLE public.elite_entries FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.elite_entries TO authenticated;
GRANT SELECT, INSERT ON TABLE public.elite_entries TO service_role;
ALTER TABLE public.elite_entries ENABLE ROW LEVEL SECURITY;
CREATE POLICY elite_entries_admin_read ON public.elite_entries FOR SELECT TO authenticated USING ((SELECT public.has_role(auth.uid(), 'admin')));

CREATE TABLE IF NOT EXISTS public.fix_paper_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  version text NOT NULL,
  side text NOT NULL CHECK (side IN ('A', 'B')),
  team text NOT NULL,
  condition_id text NOT NULL,
  market_label text NOT NULL,
  price numeric NOT NULL CHECK (price > 0 AND price < 1),
  stake_usd numeric NOT NULL CHECK (stake_usd > 0),
  fee_usd numeric NOT NULL DEFAULT 0,
  score integer NOT NULL,
  stage text NOT NULL,
  entered_at timestamptz NOT NULL,
  source_id text NOT NULL DEFAULT 'fix-index',
  source_url text NOT NULL DEFAULT 'https://polymarket.com',
  fetched_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, version)
);
CREATE TRIGGER fix_paper_entries_no_update_delete BEFORE UPDATE OR DELETE ON public.fix_paper_entries FOR EACH ROW EXECUTE FUNCTION public.wallet_prevent_mutation();
CREATE TRIGGER fix_paper_entries_no_truncate BEFORE TRUNCATE ON public.fix_paper_entries FOR EACH STATEMENT EXECUTE FUNCTION public.wallet_prevent_truncate();
REVOKE ALL ON TABLE public.fix_paper_entries FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.fix_paper_entries TO authenticated;
GRANT SELECT, INSERT ON TABLE public.fix_paper_entries TO service_role;
ALTER TABLE public.fix_paper_entries ENABLE ROW LEVEL SECURITY;
CREATE POLICY fix_paper_entries_admin_read ON public.fix_paper_entries FOR SELECT TO authenticated USING ((SELECT public.has_role(auth.uid(), 'admin')));
COMMIT;
ALTER PUBLICATION supabase_realtime ADD TABLE public.elite_entries;
NOTIFY pgrst, 'reload schema';
