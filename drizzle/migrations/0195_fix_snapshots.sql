-- 0195 (owner, 2026-11-23): history of the fix index (fix-v3), recorded by the managed research job every 5 min,
-- so the index can be validated against real outcomes. Append-only like live_fills: no UPDATE/DELETE/TRUNCATE.
-- Display/alerting and evaluation only; never a pick, a result or a settlement input.
BEGIN;
CREATE TABLE IF NOT EXISTS public.fix_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  model_version text NOT NULL,
  as_of timestamptz NOT NULL,
  stage text NOT NULL,
  score integer NOT NULL CHECK (score BETWEEN 0 AND 100),
  level text NOT NULL CHECK (level IN ('normal', 'atencao', 'suspeita', 'alta')),
  side text CHECK (side IN ('A', 'B')),
  reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
  total_usd numeric NOT NULL DEFAULT 0,
  open_price_a numeric CHECK (open_price_a IS NULL OR (open_price_a > 0 AND open_price_a < 1)),
  source_id text NOT NULL DEFAULT 'fix-index',
  source_url text NOT NULL DEFAULT 'https://polymarket.com',
  fetched_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, model_version, as_of)
);
CREATE INDEX IF NOT EXISTS fix_snapshots_match_idx ON public.fix_snapshots (match_id, as_of DESC);
CREATE INDEX IF NOT EXISTS fix_snapshots_level_idx ON public.fix_snapshots (level, as_of DESC);
CREATE TRIGGER fix_snapshots_no_update_delete BEFORE UPDATE OR DELETE ON public.fix_snapshots
  FOR EACH ROW EXECUTE FUNCTION public.wallet_prevent_mutation();
CREATE TRIGGER fix_snapshots_no_truncate BEFORE TRUNCATE ON public.fix_snapshots
  FOR EACH STATEMENT EXECUTE FUNCTION public.wallet_prevent_truncate();
REVOKE ALL ON TABLE public.fix_snapshots FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.fix_snapshots TO authenticated;
GRANT SELECT, INSERT ON TABLE public.fix_snapshots TO service_role;
ALTER TABLE public.fix_snapshots ENABLE ROW LEVEL SECURITY;
CREATE POLICY fix_snapshots_admin_read ON public.fix_snapshots FOR SELECT TO authenticated USING ((SELECT public.has_role(auth.uid(), 'admin')));
COMMIT;
NOTIFY pgrst, 'reload schema';
