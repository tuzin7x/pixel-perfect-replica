-- FACEIT official matches as dated observations (2026-11-10). Professional matches of ESEA /
-- ESL Challenger League are played on FACEIT; its official Data API shows, for one match, the
-- five players really playing on each side and the maps picked, ~15 min before the start
-- (measured: configured_at 16 min before started_at). The organizer webhook
-- (/api/public/webhooks/faceit) tells us the match id in real time; the app then reads
-- /matches/{id} and stores what it saw, with OUR server clock.
-- Internal plumbing: admin-only read, service role inserts, append-only. Evaluation only:
-- no pick, gate, stake or model reads this table until a pre-registered test passes.

CREATE TABLE IF NOT EXISTS public.faceit_match_observations (
  id bigserial PRIMARY KEY,
  faceit_match_id text NOT NULL CHECK (faceit_match_id ~ '^[A-Za-z0-9-]{4,100}$'),
  match_id uuid REFERENCES public.matches(id) ON DELETE SET NULL,
  link_method text CHECK (link_method IN ('names_time', 'roster_overlap')),
  status text NOT NULL CHECK (length(status) <= 30),
  competition_id text CHECK (length(competition_id) <= 100),
  competition_name text CHECK (length(competition_name) <= 200),
  organizer_id text CHECK (length(organizer_id) <= 100),
  best_of smallint,
  team1_name text CHECK (length(team1_name) <= 120),
  team2_name text CHECK (length(team2_name) <= 120),
  roster1 jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(roster1) = 'array' AND jsonb_array_length(roster1) <= 10),
  roster2 jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(roster2) = 'array' AND jsonb_array_length(roster2) <= 10),
  maps_picked text[] NOT NULL DEFAULT '{}' CHECK (cardinality(maps_picked) <= 7),
  faceit_scheduled_at timestamptz,
  faceit_configured_at timestamptz,
  faceit_started_at timestamptz,
  obs_hash text NOT NULL CHECK (obs_hash ~ '^[0-9a-f]{64}$'),
  observed_at timestamptz NOT NULL DEFAULT now(),
  source_id text NOT NULL DEFAULT 'faceit' CHECK (source_id = 'faceit'),
  source_url text NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (faceit_match_id, obs_hash)
);
CREATE INDEX IF NOT EXISTS faceit_match_observations_match ON public.faceit_match_observations (match_id, observed_at);
CREATE INDEX IF NOT EXISTS faceit_match_observations_seen ON public.faceit_match_observations (observed_at DESC);

REVOKE ALL ON public.faceit_match_observations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.faceit_match_observations TO authenticated;
GRANT SELECT, INSERT ON public.faceit_match_observations TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.faceit_match_observations_id_seq TO service_role;
ALTER TABLE public.faceit_match_observations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read faceit_match_observations" ON public.faceit_match_observations;
CREATE POLICY "Admins read faceit_match_observations" ON public.faceit_match_observations
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- Append-only, dated by the server clock (the app cannot choose when it "saw" something).
CREATE OR REPLACE FUNCTION public.guard_faceit_match_observation()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'faceit_observation_immutable' USING ERRCODE = 'check_violation'; END IF;
  NEW.observed_at := now();
  NEW.fetched_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS faceit_match_observations_guard ON public.faceit_match_observations;
CREATE TRIGGER faceit_match_observations_guard BEFORE INSERT OR UPDATE OR DELETE ON public.faceit_match_observations
  FOR EACH ROW EXECUTE FUNCTION public.guard_faceit_match_observation();

COMMENT ON TABLE public.faceit_match_observations IS
  'FACEIT official match as seen by us (lineups, picked maps), append-only, observed_at = server clock. Evaluation only.';

NOTIFY pgrst, 'reload schema';
