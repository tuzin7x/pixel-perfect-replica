-- Auditor review 2026-11-09 (round 2): pick chain v2. The v1 seal line carries
-- only probability1 of `inputs`, so an edit of any other frozen input would not
-- break a seal. v2 appends sha256(canonical inputs JSON, keys sorted) to every
-- v1 line (engine/ledger-digest.ts `canonicalLineV2`), with its own genesis
-- "7x-ledger-genesis-v2", starting at day 2026-11-08 (LEDGER_V2_START, the first
-- day v1 had not sealed when v2 was written). The v1 table and chain are
-- untouched and keep being sealed. Same pattern as 0038/0052: append-only,
-- signed-in read, service role writes; the public text is
-- /api/public/ledger/<day>?v=2 and the external anchor is ledger/anchor-v2.csv.
CREATE TABLE IF NOT EXISTS public.ledger_digests_v2 (
  day date PRIMARY KEY CHECK (day >= DATE '2026-11-08'),
  opinions_count integer NOT NULL CHECK (opinions_count >= 0),
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  prev_chain text NOT NULL,
  chain text NOT NULL UNIQUE CHECK (chain ~ '^[0-9a-f]{64}$'),
  sealed_at timestamptz NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION public.ledger_digests_v2_append_only() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  RAISE EXCEPTION 'ledger_digests_v2 is append-only';
END $$;
DROP TRIGGER IF EXISTS ledger_digests_v2_no_change ON public.ledger_digests_v2;
CREATE TRIGGER ledger_digests_v2_no_change BEFORE UPDATE OR DELETE ON public.ledger_digests_v2
  FOR EACH ROW EXECUTE FUNCTION public.ledger_digests_v2_append_only();
REVOKE ALL ON public.ledger_digests_v2 FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ledger_digests_v2 TO authenticated;
GRANT SELECT, INSERT ON public.ledger_digests_v2 TO service_role;
ALTER TABLE public.ledger_digests_v2 ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ledger_digests_v2_read ON public.ledger_digests_v2;
CREATE POLICY ledger_digests_v2_read ON public.ledger_digests_v2 FOR SELECT TO authenticated USING (true);
REVOKE EXECUTE ON FUNCTION public.ledger_digests_v2_append_only() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
