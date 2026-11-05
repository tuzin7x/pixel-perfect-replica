-- Map vetoes (picks/bans) parsed from Liquipedia {{MapVeto}} (CC BY-SA 3.0).
-- Display of per-team pick/ban tendencies; service role writes, signed-in read.
CREATE TABLE IF NOT EXISTS public.liquipedia_map_vetoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  page_title text NOT NULL,
  match_key text NOT NULL,
  played_at timestamptz,
  team_name text NOT NULL,
  opponent_name text NOT NULL,
  action text NOT NULL,
  map_name text NOT NULL,
  round integer NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lp_veto_action CHECK (action IN ('pick','ban')),
  CONSTRAINT lp_veto_once UNIQUE (page_title, match_key, team_name, round, action)
);
CREATE INDEX IF NOT EXISTS lp_vetoes_team ON public.liquipedia_map_vetoes (team_name, played_at DESC);
REVOKE ALL ON public.liquipedia_map_vetoes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.liquipedia_map_vetoes TO authenticated;
GRANT ALL ON public.liquipedia_map_vetoes TO service_role;
ALTER TABLE public.liquipedia_map_vetoes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Signed-in read map vetoes" ON public.liquipedia_map_vetoes;
CREATE POLICY "Signed-in read map vetoes" ON public.liquipedia_map_vetoes FOR SELECT TO authenticated USING (true);
