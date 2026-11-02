-- Source-of-truth migration for AI enrichment; MUST be applied before 0008.
-- Data collected now cannot be represented as if it existed before prior games.
CREATE TABLE IF NOT EXISTS public.faceit_team_snapshots (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
 faceit_team_id text NOT NULL,
 observed_at timestamptz NOT NULL DEFAULT now(),
 matches_played integer CHECK(matches_played>=0),
 win_rate numeric CHECK(win_rate>=0 AND win_rate<=1),
 source_url text NOT NULL,
 metrics jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS faceit_team_snapshots_asof_idx
 ON public.faceit_team_snapshots(team_id,observed_at DESC);

CREATE TABLE IF NOT EXISTS public.faceit_player_snapshots (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
 faceit_player_id text NOT NULL,
 observed_at timestamptz NOT NULL DEFAULT now(),
 elo integer CHECK(elo>=0),
 skill_level integer CHECK(skill_level BETWEEN 1 AND 10),
 source_url text NOT NULL,
 metrics jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS faceit_player_snapshots_asof_idx
 ON public.faceit_player_snapshots(player_id,observed_at DESC);

CREATE TABLE IF NOT EXISTS public.awpy_team_attestations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 report_id uuid NOT NULL UNIQUE REFERENCES public.awpy_demo_reports(id) ON DELETE RESTRICT,
 match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE RESTRICT,
 team1_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
 team2_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
 team1_steam_ids text[] NOT NULL,
 team2_steam_ids text[] NOT NULL,
 team1_adr numeric CHECK(team1_adr>=0 AND team1_adr<=1000),
 team2_adr numeric CHECK(team2_adr>=0 AND team2_adr<=1000),
 team1_kast numeric CHECK(team1_kast>=0 AND team1_kast<=100),
 team2_kast numeric CHECK(team2_kast>=0 AND team2_kast<=100),
 attested_at timestamptz NOT NULL DEFAULT now(),
 attested_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 CONSTRAINT awpy_attestation_teams_differ CHECK(team1_id<>team2_id),
 CONSTRAINT awpy_attestation_sides_nonempty CHECK(
 cardinality(team1_steam_ids)>=5 AND cardinality(team2_steam_ids)>=5)
);
-- Strengthen older environments that initially allowed three identified
-- Steam IDs. Existing confirmed rows remain intact; if old rows violate the
-- stronger gate, the migration deliberately fails for manual review.
ALTER TABLE public.awpy_team_attestations
 DROP CONSTRAINT IF EXISTS awpy_attestation_sides_nonempty;
ALTER TABLE public.awpy_team_attestations
 ADD CONSTRAINT awpy_attestation_sides_nonempty CHECK (
  cardinality(team1_steam_ids)>=5 AND cardinality(team2_steam_ids)>=5
 );
CREATE INDEX IF NOT EXISTS awpy_team_attestations_match_idx
 ON public.awpy_team_attestations(match_id,attested_at DESC);

CREATE TABLE IF NOT EXISTS public.enriched_model_audits (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 version text NOT NULL,
 evaluated_on date NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date,
 evaluated_at timestamptz NOT NULL DEFAULT now(),
 train_count integer NOT NULL DEFAULT 0,
 holdout_count integer NOT NULL DEFAULT 0,
 faceit_samples integer NOT NULL DEFAULT 0,
 awpy_samples integer NOT NULL DEFAULT 0,
 model_brier numeric,
 baseline_brier numeric,
 improvement_lower95 numeric,
 form_baseline_brier numeric,
 form_improvement_lower95 numeric,
 distinct_teams integer CHECK(distinct_teams>=0),
 eligible boolean NOT NULL DEFAULT false,
 reason text NOT NULL,
 params jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS enriched_model_audits_history_idx
 ON public.enriched_model_audits(version,evaluated_at DESC);

CREATE TABLE IF NOT EXISTS public.faceit_identity_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 kind text NOT NULL CHECK(kind IN ('team','player')),
 entity_id uuid NOT NULL,
 faceit_id text NOT NULL,
 canonical_name text NOT NULL,
 faceit_name text NOT NULL,
 source_url text NOT NULL,
 verified_at timestamptz NOT NULL DEFAULT now(),
 verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 UNIQUE(kind,entity_id,faceit_id)
);
-- The data model never permits one local team to be silently linked to
-- multiple FACEIT IDs; the provider's external ID is already UNIQUE.
CREATE UNIQUE INDEX IF NOT EXISTS faceit_one_external_per_entity
 ON public.external_ids(source_id,entity_type,entity_id)
 WHERE source_id='faceit';

CREATE OR REPLACE FUNCTION public.reject_enrichment_changes()
RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 RAISE EXCEPTION 'Evidências históricas de treinamento são imutáveis.';
END $$;

DO $$
DECLARE tbl text;
BEGIN
 FOR tbl IN SELECT unnest(ARRAY[
  'faceit_team_snapshots','faceit_player_snapshots','awpy_team_attestations',
  'enriched_model_audits','faceit_identity_reviews'
 ]) LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tbl);
  EXECUTE format('GRANT SELECT ON public.%I TO authenticated',tbl);
  EXECUTE format('GRANT ALL ON public.%I TO service_role',tbl);
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public'
    AND tablename=tbl AND policyname='Read sourced CS2 model evidence') THEN
   EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING(true)',
    'Read sourced CS2 model evidence',tbl);
  END IF;
  EXECUTE format('DROP TRIGGER IF EXISTS enrichment_guard ON public.%I',tbl);
  EXECUTE format('CREATE TRIGGER enrichment_guard BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.reject_enrichment_changes()',tbl);
 END LOOP;
END $$;

-- Transactional identity binding: avoids a half-linked profile if audit fails,
-- and fails CLOSED if the same external ID refers to another local entity.
CREATE OR REPLACE FUNCTION public.link_verified_faceit_identity(
 p_kind text,p_entity_id uuid,p_faceit_id text,
 p_canonical_name text,p_faceit_name text,p_source_url text,p_verified_by uuid
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE mapped uuid;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN
  RAISE EXCEPTION 'Somente o backend autenticado pode vincular fontes.';
 END IF;
 IF p_kind NOT IN ('team','player') OR
    p_faceit_id !~ '^[A-Za-z0-9-]{8,100}$' OR
    length(trim(p_canonical_name)) NOT BETWEEN 1 AND 120 OR
    length(trim(p_faceit_name)) NOT BETWEEN 1 AND 120 OR
    p_source_url NOT LIKE 'https://www.faceit.com/%' OR
    p_entity_id IS NULL OR p_verified_by IS NULL THEN
  RAISE EXCEPTION 'Parâmetros FACEIT inválidos.';
 END IF;
 IF (p_kind='team' AND NOT EXISTS(SELECT 1 FROM public.teams WHERE id=p_entity_id))
    OR (p_kind='player' AND NOT EXISTS(SELECT 1 FROM public.players WHERE id=p_entity_id)) THEN
  RAISE EXCEPTION 'Identidade canônica não existe.';
 END IF;
 SELECT entity_id INTO mapped FROM public.external_ids
  WHERE source_id='faceit' AND entity_type=p_kind
    AND external_id=p_faceit_id FOR UPDATE;
 IF mapped IS NOT NULL AND mapped<>p_entity_id THEN
   RAISE EXCEPTION 'Identidade externa já vinculada a outra entidade.';
 END IF;
 INSERT INTO public.external_ids(source_id,entity_type,entity_id,external_id)
 VALUES('faceit',p_kind,p_entity_id,p_faceit_id)
 ON CONFLICT (source_id,entity_type,external_id) DO NOTHING;
 -- A conflicting local mapping is rejected by faceit_one_external_per_entity.
 INSERT INTO public.faceit_identity_reviews(
 kind,entity_id,faceit_id,canonical_name,faceit_name,source_url,verified_by)
 VALUES(p_kind,p_entity_id,p_faceit_id,
  p_canonical_name,p_faceit_name,p_source_url,p_verified_by)
 ON CONFLICT(kind,entity_id,faceit_id) DO NOTHING;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.link_verified_faceit_identity(
 text,uuid,text,text,text,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.link_verified_faceit_identity(
 text,uuid,text,text,text,text,uuid) TO service_role;

-- Stronger source provenance at the DATABASE boundary. A privileged
-- programming bug must not associate FACEIT results with another team ID.
CREATE OR REPLACE FUNCTION public.verify_faceit_snapshot_identity()
RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE kind text;
DECLARE entity uuid;
DECLARE external text;
BEGIN
 IF TG_TABLE_NAME='faceit_team_snapshots' THEN
   kind:='team'; entity:=NEW.team_id; external:=NEW.faceit_team_id;
 ELSE
   kind:='player'; entity:=NEW.player_id; external:=NEW.faceit_player_id;
 END IF;
 IF NEW.observed_at>now()+interval '5 minutes' OR
    NOT EXISTS(SELECT 1 FROM public.external_ids
      WHERE source_id='faceit' AND entity_type=kind
      AND entity_id=entity AND external_id=external)
 THEN RAISE EXCEPTION 'Snapshot FACEIT sem identidade verificada ou data confiável.';
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS faceit_team_snapshot_provenance ON public.faceit_team_snapshots;
CREATE TRIGGER faceit_team_snapshot_provenance BEFORE INSERT
 ON public.faceit_team_snapshots FOR EACH ROW
 EXECUTE FUNCTION public.verify_faceit_snapshot_identity();
DROP TRIGGER IF EXISTS faceit_player_snapshot_provenance ON public.faceit_player_snapshots;
CREATE TRIGGER faceit_player_snapshot_provenance BEFORE INSERT
 ON public.faceit_player_snapshots FOR EACH ROW
 EXECUTE FUNCTION public.verify_faceit_snapshot_identity();

CREATE OR REPLACE FUNCTION public.verify_awpy_attestation()
RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE fixture record;
BEGIN
 SELECT m.id,m.team1_id,m.team2_id,m.status INTO fixture
 FROM public.awpy_demo_reports r
 JOIN public.matches m ON m.id=r.match_id
 WHERE r.id=NEW.report_id;
 IF fixture IS NULL OR fixture.id IS DISTINCT FROM NEW.match_id OR
    fixture.status <> 'finished' OR
    fixture.team1_id IS DISTINCT FROM NEW.team1_id OR
    fixture.team2_id IS DISTINCT FROM NEW.team2_id THEN
  RAISE EXCEPTION 'Demo não corresponde a uma partida e equipes oficiais verificadas.';
 END IF;
 IF EXISTS (SELECT 1 FROM unnest(NEW.team1_steam_ids) a
  JOIN unnest(NEW.team2_steam_ids) b ON a=b) OR
  (SELECT count(DISTINCT x) FROM unnest(NEW.team1_steam_ids) x) <>
    cardinality(NEW.team1_steam_ids) OR
  (SELECT count(DISTINCT x) FROM unnest(NEW.team2_steam_ids) x) <>
    cardinality(NEW.team2_steam_ids) THEN
  RAISE EXCEPTION 'Uma demo não pode atribuir o mesmo Steam ID a duas posições.';
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS awpy_team_attestation_provenance ON public.awpy_team_attestations;
CREATE TRIGGER awpy_team_attestation_provenance BEFORE INSERT
 ON public.awpy_team_attestations FOR EACH ROW
 EXECUTE FUNCTION public.verify_awpy_attestation();

-- Model evidence includes private player identifiers and operator reviews.
-- Restrict direct client SELECT; only admin can inspect those rows.
DO $$
DECLARE tbl text;
BEGIN
 FOR tbl IN SELECT unnest(ARRAY[
   'faceit_team_snapshots','faceit_player_snapshots','awpy_team_attestations',
   'enriched_model_audits','faceit_identity_reviews'
 ]) LOOP
  EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',
    'Read sourced CS2 model evidence',tbl);
  EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',
    'Read sourced FACEIT identity reviews',tbl);
  EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',
    'Admins view verified AI evidence',tbl);
  EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING(public.has_role(auth.uid(),''admin''))',
    'Admins view verified AI evidence',tbl);
 END LOOP;
END $$;
