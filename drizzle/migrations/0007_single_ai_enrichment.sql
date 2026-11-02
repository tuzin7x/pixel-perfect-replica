-- CS2 Intelligence AI V2: historical modes remain immutable and readable.
ALTER TABLE public.bot_picks DROP CONSTRAINT IF EXISTS bot_picks_mode_check;
ALTER TABLE public.bot_picks ADD CONSTRAINT bot_picks_mode_check CHECK (mode IN ('ai','sniper','analyst','underdog'));
ALTER TABLE public.bot_catalog_signals DROP CONSTRAINT IF EXISTS bot_catalog_signals_mode_check;
ALTER TABLE public.bot_catalog_signals ADD CONSTRAINT bot_catalog_signals_mode_check CHECK (mode IN ('ai','sniper','analyst','underdog'));
-- Preserve existing metrics and extend its source list.
CREATE OR REPLACE FUNCTION public.bot_winrate_metrics(p_since timestamptz DEFAULT NULL)
RETURNS TABLE(mode text,total_picks bigint,pending_picks bigint,wins bigint,losses bigint,voids bigint,staked_units numeric,net_units numeric,average_odds numeric,average_stake numeric,max_drawdown_units numeric)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
WITH modes(mode) AS (VALUES ('ai'::text),('sniper'::text),('analyst'::text),('underdog'::text)),
eligible AS (SELECT * FROM public.bot_picks WHERE p_since IS NULL OR created_at>=p_since),
totals AS (
 SELECT e.mode,COUNT(*) AS total_picks,COUNT(*) FILTER(WHERE outcome='pending') AS pending_picks,
 COUNT(*) FILTER(WHERE outcome='won') AS wins,COUNT(*) FILTER(WHERE outcome='lost') AS losses,
 COUNT(*) FILTER(WHERE outcome='void') AS voids,
 COALESCE(SUM(stake_units) FILTER(WHERE outcome IN ('won','lost')),0) AS staked_units,
 COALESCE(SUM(profit_units) FILTER(WHERE outcome IN ('won','lost')),0) AS net_units,
 AVG(odds_decimal) FILTER(WHERE outcome IN ('won','lost') AND stake_units>0) AS average_odds,
 AVG(stake_units) FILTER(WHERE outcome IN ('won','lost') AND stake_units>0) AS average_stake
 FROM eligible e GROUP BY e.mode),
equity AS (SELECT e.mode,e.id,e.settled_at,
 SUM(COALESCE(e.profit_units,0)) OVER (
 PARTITION BY e.mode ORDER BY e.settled_at,e.id ROWS UNBOUNDED PRECEDING) AS running_profit
 FROM eligible e WHERE e.outcome IN ('won','lost','void') AND e.settled_at IS NOT NULL),
highs AS (SELECT mode,GREATEST(0,MAX(running_profit) OVER (
 PARTITION BY mode ORDER BY settled_at,id ROWS UNBOUNDED PRECEDING)) AS peak,running_profit FROM equity),
drawdowns AS (SELECT mode,COALESCE(MAX(peak-running_profit),0) AS max_drawdown_units
 FROM highs GROUP BY mode)
SELECT m.mode,COALESCE(t.total_picks,0),COALESCE(t.pending_picks,0),
COALESCE(t.wins,0),COALESCE(t.losses,0),COALESCE(t.voids,0),
COALESCE(t.staked_units,0),COALESCE(t.net_units,0),
t.average_odds,t.average_stake,COALESCE(d.max_drawdown_units,0)
FROM modes m LEFT JOIN totals t ON t.mode=m.mode LEFT JOIN drawdowns d ON d.mode=m.mode;
$$;

-- Historical observations, not reconstructed historical truth: observed_at is when
-- we actually received the data. Never use a snapshot for games before that time.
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

-- An imported demo has no trustworthy team affiliation until an admin explicitly
-- attributes the Steam IDs of its players to both teams in the finished fixture.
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
   cardinality(team1_steam_ids)>=1 AND cardinality(team2_steam_ids)>=1)
);
CREATE INDEX IF NOT EXISTS awpy_team_attestations_match_idx
 ON public.awpy_team_attestations(match_id,attested_at DESC);

-- One reproducible, dated evaluation of the current candidate per UTC day.
CREATE TABLE IF NOT EXISTS public.enriched_model_audits (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 version text NOT NULL,
 evaluated_on date NOT NULL DEFAULT (now() at time zone 'UTC')::date,
 evaluated_at timestamptz NOT NULL DEFAULT now(),
 train_count integer NOT NULL DEFAULT 0,
 holdout_count integer NOT NULL DEFAULT 0,
 faceit_samples integer NOT NULL DEFAULT 0,
 awpy_samples integer NOT NULL DEFAULT 0,
 model_brier numeric,
 baseline_brier numeric,
 improvement_lower95 numeric,
 eligible boolean NOT NULL DEFAULT false,
 reason text NOT NULL,
 params jsonb NOT NULL DEFAULT '{}'::jsonb,
 UNIQUE(version,evaluated_on)
);
-- Service-role-only mutations. Historical rows cannot be rewritten.
DO $$
DECLARE tbl text;
BEGIN
 FOR tbl IN SELECT unnest(ARRAY[
  'faceit_team_snapshots','faceit_player_snapshots','awpy_team_attestations','enriched_model_audits'
 ]) LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tbl);
  EXECUTE format('GRANT SELECT ON public.%I TO authenticated',tbl);
  EXECUTE format('GRANT ALL ON public.%I TO service_role',tbl);
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public'
    AND tablename=tbl AND policyname='Read sourced CS2 model evidence') THEN
   EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING(true)',
     'Read sourced CS2 model evidence',tbl);
  END IF;
 END LOOP;
END $$;
-- No update/delete of immutable snapshots, attestations, or evaluations.
CREATE OR REPLACE FUNCTION public.reject_enrichment_changes()
RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN RAISE EXCEPTION 'Evidências históricas de treinamento são imutáveis.'; END $$;
DO $$
DECLARE tbl text;
BEGIN
 FOR tbl IN SELECT unnest(ARRAY[
  'faceit_team_snapshots','faceit_player_snapshots','awpy_team_attestations','enriched_model_audits'
 ]) LOOP
  EXECUTE format('DROP TRIGGER IF EXISTS enrichment_guard ON public.%I',tbl);
  EXECUTE format('CREATE TRIGGER enrichment_guard BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.reject_enrichment_changes()',tbl);
 END LOOP;
END $$;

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
ALTER TABLE public.faceit_identity_reviews ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.faceit_identity_reviews TO authenticated;
GRANT ALL ON public.faceit_identity_reviews TO service_role;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public'
    AND tablename='faceit_identity_reviews' AND policyname='Read sourced FACEIT identity reviews') THEN
  CREATE POLICY "Read sourced FACEIT identity reviews"
    ON public.faceit_identity_reviews FOR SELECT TO authenticated USING(true);
 END IF;
END $$;
CREATE TRIGGER faceit_identity_reviews_guard
 BEFORE UPDATE OR DELETE ON public.faceit_identity_reviews FOR EACH ROW
 EXECUTE FUNCTION public.reject_enrichment_changes();
