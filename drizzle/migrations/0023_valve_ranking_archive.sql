-- Official Valve Regional Standings (VRS Global) archive: one row per team per
-- monthly edition, copied verbatim from ValveSoftware/counter-strike_regional_standings.
-- Used for AS-OF evidence: a match may only use an edition published before
-- its kickoff (rank and the five-player roster Valve listed on that date).
-- Signed-in users read; only server code (service role) writes.
CREATE TABLE IF NOT EXISTS public.valve_ranking_entries (
  published_on date NOT NULL,
  position integer NOT NULL,
  points integer NOT NULL,
  team_name text NOT NULL,
  team_key text NOT NULL,
  roster text[] NOT NULL DEFAULT '{}',
  source_url text NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (published_on, position),
  CONSTRAINT valve_entries_position CHECK (position BETWEEN 1 AND 2000),
  CONSTRAINT valve_entries_points CHECK (points >= 0),
  CONSTRAINT valve_entries_source CHECK (source_url LIKE 'https://raw.githubusercontent.com/ValveSoftware/counter-strike_regional_standings/%')
);
CREATE INDEX IF NOT EXISTS valve_entries_team_date ON public.valve_ranking_entries (team_key, published_on DESC);

REVOKE ALL ON public.valve_ranking_entries FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.valve_ranking_entries TO authenticated;
GRANT ALL ON public.valve_ranking_entries TO service_role;
ALTER TABLE public.valve_ranking_entries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Signed-in read Valve archive" ON public.valve_ranking_entries;
CREATE POLICY "Signed-in read Valve archive" ON public.valve_ranking_entries
  FOR SELECT TO authenticated USING (true);
