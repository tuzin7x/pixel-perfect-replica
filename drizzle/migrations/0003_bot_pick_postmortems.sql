-- Reviews are add-only; never rewrite the original prediction or pick.
-- No player-level blame without a per-match primary source.
CREATE TABLE IF NOT EXISTS public.bot_pick_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pick_id uuid NOT NULL UNIQUE REFERENCES public.bot_picks(id) ON DELETE RESTRICT,
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE RESTRICT,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  analysis_version text NOT NULL DEFAULT 'postgame-factual-v1',
  summary text NOT NULL,
  observed jsonb NOT NULL DEFAULT '{}'::jsonb,
  missing_evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  CHECK (length(trim(summary)) > 10)
);
CREATE INDEX IF NOT EXISTS bot_pick_reviews_match_idx
  ON public.bot_pick_reviews(match_id);
ALTER TABLE public.bot_pick_reviews ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.bot_pick_reviews TO authenticated;
GRANT SELECT,INSERT ON public.bot_pick_reviews TO service_role;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename='bot_pick_reviews'
      AND policyname='Signed-in users read factual postgame reviews'
  ) THEN
    CREATE POLICY "Signed-in users read factual postgame reviews"
      ON public.bot_pick_reviews FOR SELECT TO authenticated USING (true);
  END IF;
END $$;
