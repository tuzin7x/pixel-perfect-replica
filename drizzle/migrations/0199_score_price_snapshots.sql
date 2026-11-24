-- 0199 (owner, 2026-11-24): "Placar × preço" in test. Every live match, each research run (5 min): the series chance
-- from the official Polymarket score alone (engine/live-win-prob.ts) and the live market price of the series, so the
-- divergence can be validated against the result before it is ever used. Append-only like fix_snapshots.
-- Evaluation only; never a pick, a result or a settlement input (R52).
BEGIN;
CREATE TABLE IF NOT EXISTS public.score_price_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  model_version text NOT NULL,
  as_of timestamptz NOT NULL,
  best_of smallint NOT NULL CHECK (best_of IN (1, 3, 5)),
  maps_a smallint NOT NULL CHECK (maps_a BETWEEN 0 AND 3),
  maps_b smallint NOT NULL CHECK (maps_b BETWEEN 0 AND 3),
  rounds_a smallint CHECK (rounds_a IS NULL OR rounds_a BETWEEN 0 AND 99),
  rounds_b smallint CHECK (rounds_b IS NULL OR rounds_b BETWEEN 0 AND 99),
  current_map smallint,
  pre_a numeric CHECK (pre_a IS NULL OR (pre_a > 0 AND pre_a < 1)),
  score_a numeric NOT NULL CHECK (score_a >= 0 AND score_a <= 1),
  market_a numeric CHECK (market_a IS NULL OR (market_a > 0 AND market_a < 1)),
  divergence_pts integer,
  raw_score text NOT NULL,
  source_id text NOT NULL DEFAULT 'polymarket-gamma-clob',
  source_url text NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, model_version, as_of)
);
CREATE INDEX IF NOT EXISTS score_price_snapshots_match_idx ON public.score_price_snapshots (match_id, as_of DESC);
CREATE TRIGGER score_price_snapshots_no_update_delete BEFORE UPDATE OR DELETE ON public.score_price_snapshots
  FOR EACH ROW EXECUTE FUNCTION public.wallet_prevent_mutation();
CREATE TRIGGER score_price_snapshots_no_truncate BEFORE TRUNCATE ON public.score_price_snapshots
  FOR EACH STATEMENT EXECUTE FUNCTION public.wallet_prevent_truncate();
REVOKE ALL ON TABLE public.score_price_snapshots FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.score_price_snapshots TO authenticated;
GRANT SELECT, INSERT ON TABLE public.score_price_snapshots TO service_role;
ALTER TABLE public.score_price_snapshots ENABLE ROW LEVEL SECURITY;
CREATE POLICY score_price_snapshots_admin_read ON public.score_price_snapshots FOR SELECT TO authenticated USING ((SELECT public.has_role(auth.uid(), 'admin')));
COMMIT;
NOTIFY pgrst, 'reload schema';
