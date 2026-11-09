-- Auditor review 2026-11-09: second public chain, for the RESULTS. One sealed
-- SHA-256 digest per UTC day of picks settled that day (won/lost/void lines
-- `id|outcome|winner_team_id|settled_at`, engine/ledger-digest.ts), chained,
-- sealed from D+2 by sealLedgerDays (research job). Same pattern as
-- ledger_digests (0038): append-only, signed-in read, service role writes.
-- The pick chain (ledger_digests) is unchanged.
CREATE TABLE IF NOT EXISTS public.ledger_outcome_digests (
  day date PRIMARY KEY,
  settled_count integer NOT NULL CHECK (settled_count >= 0),
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  prev_chain text NOT NULL,
  chain text NOT NULL UNIQUE CHECK (chain ~ '^[0-9a-f]{64}$'),
  sealed_at timestamptz NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION public.ledger_outcome_digests_append_only() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  RAISE EXCEPTION 'ledger_outcome_digests is append-only';
END $$;
DROP TRIGGER IF EXISTS ledger_outcome_digests_no_change ON public.ledger_outcome_digests;
CREATE TRIGGER ledger_outcome_digests_no_change BEFORE UPDATE OR DELETE ON public.ledger_outcome_digests
  FOR EACH ROW EXECUTE FUNCTION public.ledger_outcome_digests_append_only();
REVOKE ALL ON public.ledger_outcome_digests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ledger_outcome_digests TO authenticated;
GRANT ALL ON public.ledger_outcome_digests TO service_role;
ALTER TABLE public.ledger_outcome_digests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ledger_outcome_digests_read ON public.ledger_outcome_digests;
CREATE POLICY ledger_outcome_digests_read ON public.ledger_outcome_digests FOR SELECT TO authenticated USING (true);
REVOKE EXECUTE ON FUNCTION public.ledger_outcome_digests_append_only() FROM PUBLIC, anon, authenticated;
