-- Links PandaScore tournaments (our fixtures) to Liquipedia tournament pages,
-- found with the official MediaWiki search API. Lets the map collector read
-- the S/A events that the tier categories (sorted by category timestamp) miss.
-- Admin-only plumbing; service role writes.
CREATE TABLE IF NOT EXISTS public.liquipedia_tournament_links (
  pandascore_name text PRIMARY KEY,
  tier text,
  liquipedia_title text,
  searched_at timestamptz NOT NULL DEFAULT now(),
  candidates jsonb NOT NULL DEFAULT '[]'::jsonb,
  CONSTRAINT lp_links_name_len CHECK (char_length(pandascore_name) BETWEEN 1 AND 200)
);
REVOKE ALL ON public.liquipedia_tournament_links FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.liquipedia_tournament_links TO authenticated;
GRANT ALL ON public.liquipedia_tournament_links TO service_role;
ALTER TABLE public.liquipedia_tournament_links ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read lp tournament links" ON public.liquipedia_tournament_links;
CREATE POLICY "Admins read lp tournament links" ON public.liquipedia_tournament_links
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
