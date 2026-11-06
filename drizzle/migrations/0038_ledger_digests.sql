-- Public tamper-evident ledger: one sealed SHA-256 digest per UTC day of
-- recorded picks (pregame_opinions), chained. Append-only; service role writes.
CREATE TABLE IF NOT EXISTS public.ledger_digests (
  day date PRIMARY KEY,
  opinions_count integer NOT NULL CHECK (opinions_count >= 0),
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  prev_chain text NOT NULL,
  chain text NOT NULL UNIQUE CHECK (chain ~ '^[0-9a-f]{64}$'),
  sealed_at timestamptz NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION public.ledger_digests_append_only() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  RAISE EXCEPTION 'ledger_digests is append-only';
END $$;
DROP TRIGGER IF EXISTS ledger_digests_no_change ON public.ledger_digests;
CREATE TRIGGER ledger_digests_no_change BEFORE UPDATE OR DELETE ON public.ledger_digests
  FOR EACH ROW EXECUTE FUNCTION public.ledger_digests_append_only();
REVOKE ALL ON public.ledger_digests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ledger_digests TO authenticated;
ALTER TABLE public.ledger_digests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ledger_digests_read ON public.ledger_digests;
CREATE POLICY ledger_digests_read ON public.ledger_digests FOR SELECT TO authenticated USING (true);
