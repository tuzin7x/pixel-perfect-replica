-- Performance review round 2 (2026-11-09): cache shared by every Worker isolate for
-- server payloads that are IDENTICAL for every viewer (Bot WinRate dashboard, pick
-- ledger history, fictitious bankrolls, Valve ranking, the match-page Elo report).
-- Written and read ONLY by the server with the service role, after the caller is
-- authenticated (src/lib/shared-cache.server.ts); viewer-specific variants (admin
-- flag) are part of the key. No data, grant or policy of any other table changes.
CREATE TABLE IF NOT EXISTS public.shared_cache (
  key text PRIMARY KEY CHECK (length(key) BETWEEN 1 AND 200),
  payload jsonb NOT NULL,
  computed_at timestamptz NOT NULL DEFAULT now(),
  -- Backstop for the small instance: the helper never writes a JSON body above
  -- 512 KB; jsonb::text adds spaces, hence the larger database limit.
  CONSTRAINT shared_cache_payload_size CHECK (octet_length(payload::text) <= 655360)
);
REVOKE ALL ON public.shared_cache FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.shared_cache TO service_role;
ALTER TABLE public.shared_cache ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read shared cache" ON public.shared_cache;
CREATE POLICY "Admins read shared cache" ON public.shared_cache FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

NOTIFY pgrst, 'reload schema';
