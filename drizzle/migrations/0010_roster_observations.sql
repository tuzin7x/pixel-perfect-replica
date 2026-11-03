-- Immutable roster publication history from real PandaScore team calls.
-- Each record exists only from its actual observation timestamp onward.
CREATE TABLE IF NOT EXISTS public.pandascore_roster_observations(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
 pandascore_team_id text NOT NULL CHECK(pandascore_team_id ~ '^[0-9]{1,18}$'),
 observed_at timestamptz NOT NULL DEFAULT now(),
 player_ids uuid[] NOT NULL CHECK(cardinality(player_ids) BETWEEN 5 AND 10),
 source_url text NOT NULL CHECK(source_url LIKE 'https://api.pandascore.co/teams/%'),
 UNIQUE(team_id,observed_at)
);
CREATE INDEX IF NOT EXISTS pandascore_roster_asof_idx
 ON public.pandascore_roster_observations(team_id,observed_at DESC);

CREATE OR REPLACE FUNCTION public.verify_pandascore_roster_observation()
 RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE roster_player uuid;
BEGIN
 IF NEW.observed_at>now()+interval '5 minutes' OR
    (SELECT count(DISTINCT u.id) FROM unnest(NEW.player_ids) AS u(id))<>
      cardinality(NEW.player_ids) OR
    NOT EXISTS(SELECT 1 FROM public.external_ids
      WHERE source_id='pandascore' AND entity_type='team'
        AND entity_id=NEW.team_id AND external_id=NEW.pandascore_team_id)
 THEN RAISE EXCEPTION 'Publicação de elenco com origem não verificada.';
 END IF;
 FOREACH roster_player IN ARRAY NEW.player_ids LOOP
   IF NOT EXISTS (SELECT 1 FROM public.external_ids
      WHERE source_id='pandascore' AND entity_type='player'
        AND entity_id=roster_player)
   THEN RAISE EXCEPTION 'Jogador sem vínculo PandaScore na observação de elenco.';
   END IF;
 END LOOP;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS pandascore_roster_provenance
  ON public.pandascore_roster_observations;
CREATE TRIGGER pandascore_roster_provenance BEFORE INSERT
 ON public.pandascore_roster_observations FOR EACH ROW
 EXECUTE FUNCTION public.verify_pandascore_roster_observation();

DROP TRIGGER IF EXISTS pandascore_roster_immutability
  ON public.pandascore_roster_observations;
CREATE TRIGGER pandascore_roster_immutability BEFORE UPDATE OR DELETE
 ON public.pandascore_roster_observations FOR EACH ROW
 EXECUTE FUNCTION public.reject_enrichment_changes();

ALTER TABLE public.pandascore_roster_observations ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.pandascore_roster_observations TO service_role;
GRANT SELECT ON public.pandascore_roster_observations TO authenticated;
DROP POLICY IF EXISTS "Admin reads PandaScore roster observations"
 ON public.pandascore_roster_observations;
CREATE POLICY "Admin reads PandaScore roster observations"
 ON public.pandascore_roster_observations FOR SELECT TO authenticated
 USING(public.has_role(auth.uid(),'admin'));
),
 observed_at timestamptz NOT NULL DEFAULT now(),
 player_ids uuid[] NOT NULL CHECK(cardinality(player_ids) BETWEEN 5 AND 10),
 source_url text NOT NULL CHECK(source_url LIKE 'https://api.pandascore.co/teams/%'),
 UNIQUE(team_id,observed_at)
);
CREATE INDEX IF NOT EXISTS pandascore_roster_asof_idx
 ON public.pandascore_roster_observations(team_id,observed_at DESC);

CREATE OR REPLACE FUNCTION public.verify_pandascore_roster_observation()
 RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE roster_player uuid;
BEGIN
 IF NEW.observed_at>now()+interval '5 minutes' OR
    (SELECT count(DISTINCT p) FROM unnest(NEW.player_ids) p)<>
      cardinality(NEW.player_ids) OR
    NOT EXISTS(SELECT 1 FROM public.external_ids
      WHERE source_id='pandascore' AND entity_type='team'
        AND entity_id=NEW.team_id AND external_id=NEW.pandascore_team_id)
 THEN RAISE EXCEPTION 'Publicação de elenco com origem não verificada.';
 END IF;
 FOREACH roster_player IN ARRAY NEW.player_ids LOOP
   IF NOT EXISTS (SELECT 1 FROM public.external_ids
      WHERE source_id='pandascore' AND entity_type='player'
        AND entity_id=roster_player)
   THEN RAISE EXCEPTION 'Jogador sem vínculo PandaScore na observação de elenco.';
   END IF;
 END LOOP;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS pandascore_roster_provenance
  ON public.pandascore_roster_observations;
CREATE TRIGGER pandascore_roster_provenance BEFORE INSERT
 ON public.pandascore_roster_observations FOR EACH ROW
 EXECUTE FUNCTION public.verify_pandascore_roster_observation();

DROP TRIGGER IF EXISTS pandascore_roster_immutability
  ON public.pandascore_roster_observations;
CREATE TRIGGER pandascore_roster_immutability BEFORE UPDATE OR DELETE
 ON public.pandascore_roster_observations FOR EACH ROW
 EXECUTE FUNCTION public.reject_enrichment_changes();

ALTER TABLE public.pandascore_roster_observations ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.pandascore_roster_observations TO service_role;
GRANT SELECT ON public.pandascore_roster_observations TO authenticated;
DROP POLICY IF EXISTS "Admin reads PandaScore roster observations"
 ON public.pandascore_roster_observations;
CREATE POLICY "Admin reads PandaScore roster observations"
 ON public.pandascore_roster_observations FOR SELECT TO authenticated
 USING(public.has_role(auth.uid(),'admin'));
