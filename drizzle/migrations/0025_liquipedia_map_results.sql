-- Liquipedia map results (official MediaWiki API, CC BY-SA 3.0).
-- Approved by the project owner on 2026-11-05 to compute per-team map win
-- rates (last 90 days) for the pre-game dossier. Display/research only until a
-- chronological backtest shows a map feature improves picks.
-- Writes: service role only. Results readable by signed-in users (competitive
-- data); the crawl queue is admin-only plumbing.

CREATE TABLE IF NOT EXISTS public.liquipedia_map_pages (
  title text PRIMARY KEY,
  tier text,
  parent_title text,
  discovered_at timestamptz NOT NULL DEFAULT now(),
  last_fetched_at timestamptz,
  page_id text,
  revision_id text,
  matches_found integer NOT NULL DEFAULT 0,
  last_status text,
  CONSTRAINT lp_map_pages_title_len CHECK (char_length(title) BETWEEN 1 AND 200)
);
CREATE INDEX IF NOT EXISTS lp_map_pages_due ON public.liquipedia_map_pages (last_fetched_at NULLS FIRST);

CREATE TABLE IF NOT EXISTS public.liquipedia_map_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  page_title text NOT NULL,
  match_key text NOT NULL,
  played_at timestamptz,
  team1_name text NOT NULL,
  team2_name text NOT NULL,
  best_of integer,
  map_index integer NOT NULL,
  map_name text NOT NULL,
  score1 integer NOT NULL,
  score2 integer NOT NULL,
  revision_id text NOT NULL,
  source_url text NOT NULL,
  parser_version text NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lp_map_results_once UNIQUE (page_title, match_key, map_index),
  CONSTRAINT lp_map_results_scores CHECK (score1 >= 0 AND score2 >= 0 AND score1 <> score2),
  CONSTRAINT lp_map_results_index CHECK (map_index BETWEEN 1 AND 7)
);
CREATE INDEX IF NOT EXISTS lp_map_results_team1 ON public.liquipedia_map_results (team1_name, played_at DESC);
CREATE INDEX IF NOT EXISTS lp_map_results_team2 ON public.liquipedia_map_results (team2_name, played_at DESC);

REVOKE ALL ON public.liquipedia_map_pages FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.liquipedia_map_results FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.liquipedia_map_pages TO authenticated;
GRANT SELECT ON public.liquipedia_map_results TO authenticated;
GRANT ALL ON public.liquipedia_map_pages, public.liquipedia_map_results TO service_role;
ALTER TABLE public.liquipedia_map_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.liquipedia_map_results ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read map crawl queue" ON public.liquipedia_map_pages;
CREATE POLICY "Admins read map crawl queue" ON public.liquipedia_map_pages
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
DROP POLICY IF EXISTS "Signed-in read map results" ON public.liquipedia_map_results;
CREATE POLICY "Signed-in read map results" ON public.liquipedia_map_results
  FOR SELECT TO authenticated USING (true);
