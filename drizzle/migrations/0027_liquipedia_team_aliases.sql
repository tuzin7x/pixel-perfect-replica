-- Liquipedia team-template short names ("fnc") -> canonical template name
-- ("fnatic"), resolved through Template:TeamShort/<short> redirects (official
-- API). Used to key map results by team. Applied 2026-11-05.
CREATE TABLE IF NOT EXISTS public.liquipedia_team_aliases (
  short_name text PRIMARY KEY,
  canonical_name text NOT NULL,
  resolved_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lp_alias_len CHECK (char_length(short_name) BETWEEN 1 AND 120 AND char_length(canonical_name) BETWEEN 1 AND 120)
);
REVOKE ALL ON public.liquipedia_team_aliases FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.liquipedia_team_aliases TO authenticated;
GRANT ALL ON public.liquipedia_team_aliases TO service_role;
ALTER TABLE public.liquipedia_team_aliases ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Signed-in read team aliases" ON public.liquipedia_team_aliases;
CREATE POLICY "Signed-in read team aliases" ON public.liquipedia_team_aliases FOR SELECT TO authenticated USING (true);
