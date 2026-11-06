-- One team identity across sources (owner-approved 2026-11-06): every external
-- team name (Liquipedia today; VRS/FACEIT later) resolves to our teams.id.
-- Filled automatically by resolveTeamAliases (exact normalised-name match, or
-- >=2 agreeing series co-matched with our own fixtures). Competitive data:
-- signed-in read, service role writes.
CREATE TABLE IF NOT EXISTS public.team_aliases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source text NOT NULL,
  alias text NOT NULL,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  method text NOT NULL,
  evidence text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT team_aliases_once UNIQUE (source, alias),
  CONSTRAINT team_aliases_source CHECK (source IN ('liquipedia','vrs','faceit','pandascore')),
  CONSTRAINT team_aliases_method CHECK (method IN ('name_key','co_match','manual'))
);
CREATE INDEX IF NOT EXISTS team_aliases_team ON public.team_aliases (team_id);
REVOKE ALL ON public.team_aliases FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.team_aliases TO authenticated;
GRANT ALL ON public.team_aliases TO service_role;
ALTER TABLE public.team_aliases ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Signed-in read team aliases" ON public.team_aliases;
CREATE POLICY "Signed-in read team aliases" ON public.team_aliases FOR SELECT TO authenticated USING (true);
