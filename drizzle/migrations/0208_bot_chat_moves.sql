-- 0208 (owner, 2026-11-25): live chat of the bot on each match ("ele vai escrevendo como se fosse uma pessoa, mostrando
-- a call dele") and its position moves with its US$ 100 bank per match (entry US$ 50 in fix_paper_entries, one
-- reinforcement of US$ 50, one sale of everything). Both append-only (no UPDATE/DELETE/TRUNCATE), written only by the
-- server (service role), read by staff; the site serves them to approved accounts through server functions.
-- Paper only: never a real order. Rollback: DROP TABLE public.bot_chat, public.bot_moves.
BEGIN;
CREATE TABLE IF NOT EXISTS public.bot_chat (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  version text NOT NULL,
  key text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('pensamento', 'call', 'placar', 'risco')),
  action text CHECK (action IN ('entrar', 'reforcar', 'vender', 'segurar', 'passar', 'observar')),
  text text NOT NULL CHECK (length(text) <= 700),
  state text,
  price numeric CHECK (price IS NULL OR (price > 0 AND price < 1)),
  at timestamptz NOT NULL,
  source_id text NOT NULL DEFAULT 'bot-brain',
  source_url text NOT NULL DEFAULT 'https://polymarket.com',
  fetched_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, version, key)
);
CREATE INDEX IF NOT EXISTS bot_chat_match_at ON public.bot_chat (match_id, at);
CREATE TRIGGER bot_chat_no_update_delete BEFORE UPDATE OR DELETE ON public.bot_chat FOR EACH ROW EXECUTE FUNCTION public.wallet_prevent_mutation();
CREATE TRIGGER bot_chat_no_truncate BEFORE TRUNCATE ON public.bot_chat FOR EACH STATEMENT EXECUTE FUNCTION public.wallet_prevent_truncate();
REVOKE ALL ON TABLE public.bot_chat FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.bot_chat TO authenticated;
GRANT SELECT, INSERT ON TABLE public.bot_chat TO service_role;
ALTER TABLE public.bot_chat ENABLE ROW LEVEL SECURITY;
CREATE POLICY bot_chat_admin_read ON public.bot_chat FOR SELECT TO authenticated USING ((SELECT public.has_role(auth.uid(), 'admin')));

CREATE TABLE IF NOT EXISTS public.bot_moves (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  version text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('reforco', 'venda')),
  side text NOT NULL CHECK (side IN ('A', 'B')),
  usd numeric NOT NULL CHECK (usd >= 0),
  price numeric NOT NULL CHECK (price > 0 AND price < 1),
  shares numeric NOT NULL CHECK (shares > 0),
  fee_usd numeric NOT NULL DEFAULT 0,
  reason text NOT NULL,
  at timestamptz NOT NULL,
  source_id text NOT NULL DEFAULT 'bot-brain',
  source_url text NOT NULL DEFAULT 'https://polymarket.com',
  fetched_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, version, kind)
);
CREATE TRIGGER bot_moves_no_update_delete BEFORE UPDATE OR DELETE ON public.bot_moves FOR EACH ROW EXECUTE FUNCTION public.wallet_prevent_mutation();
CREATE TRIGGER bot_moves_no_truncate BEFORE TRUNCATE ON public.bot_moves FOR EACH STATEMENT EXECUTE FUNCTION public.wallet_prevent_truncate();
REVOKE ALL ON TABLE public.bot_moves FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.bot_moves TO authenticated;
GRANT SELECT, INSERT ON TABLE public.bot_moves TO service_role;
ALTER TABLE public.bot_moves ENABLE ROW LEVEL SECURITY;
CREATE POLICY bot_moves_admin_read ON public.bot_moves FOR SELECT TO authenticated USING ((SELECT public.has_role(auth.uid(), 'admin')));
COMMIT;
NOTIFY pgrst, 'reload schema';
