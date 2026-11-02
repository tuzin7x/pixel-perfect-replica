-- ===== Enums =====
CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE TYPE public.match_format AS ENUM ('BO1', 'BO3', 'BO5');
CREATE TYPE public.match_status AS ENUM ('upcoming', 'live', 'finished', 'cancelled', 'postponed');
CREATE TYPE public.source_status AS ENUM ('connected', 'pending_config', 'blocked', 'error', 'disabled');
CREATE TYPE public.sync_status AS ENUM ('running', 'success', 'partial', 'error');
CREATE TYPE public.veto_action AS ENUM ('pick', 'ban', 'decider');
CREATE TYPE public.stat_period AS ENUM ('last5', 'last10', 'd30', 'd90', 'all');

-- ===== Generic updated_at trigger =====
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;

-- ===== Profiles =====
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text,
  timezone text NOT NULL DEFAULT 'America/Sao_Paulo',
  preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own profile select" ON public.profiles FOR SELECT TO authenticated USING (auth.uid() = id);
CREATE POLICY "Own profile insert" ON public.profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);
CREATE POLICY "Own profile update" ON public.profiles FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);
CREATE TRIGGER profiles_updated BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ===== Roles =====
CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own roles select" ON public.user_roles FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$$;

-- New user: profile + 'user' role; the very first account becomes admin.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name)
  VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data->>'display_name', NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)));
  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'user');
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE role = 'admin') THEN
    INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'admin');
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ===== Data sources & sync logs =====
CREATE TABLE public.data_sources (
  id text PRIMARY KEY,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('api', 'scraper', 'manual')),
  status public.source_status NOT NULL DEFAULT 'pending_config',
  description text,
  requires_license boolean NOT NULL DEFAULT false,
  license_note text,
  base_url text,
  capabilities text[] NOT NULL DEFAULT '{}',
  priority int NOT NULL DEFAULT 100,
  enabled boolean NOT NULL DEFAULT false,
  last_sync_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.data_sources TO authenticated;
GRANT UPDATE ON public.data_sources TO authenticated;
GRANT ALL ON public.data_sources TO service_role;
ALTER TABLE public.data_sources ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Sources readable" ON public.data_sources FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admins update sources" ON public.data_sources FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE TRIGGER data_sources_updated BEFORE UPDATE ON public.data_sources FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.data_sync_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id text NOT NULL REFERENCES public.data_sources(id) ON DELETE CASCADE,
  job_type text NOT NULL,
  status public.sync_status NOT NULL DEFAULT 'running',
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  items_fetched int NOT NULL DEFAULT 0,
  items_upserted int NOT NULL DEFAULT 0,
  error_message text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  triggered_by uuid
);
CREATE INDEX data_sync_logs_source_idx ON public.data_sync_logs (source_id, started_at DESC);
GRANT SELECT ON public.data_sync_logs TO authenticated;
GRANT ALL ON public.data_sync_logs TO service_role;
ALTER TABLE public.data_sync_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read sync logs" ON public.data_sync_logs FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- ===== Cross-provider identity mapping =====
CREATE TABLE public.external_ids (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL CHECK (entity_type IN ('team', 'player', 'tournament', 'match')),
  entity_id uuid NOT NULL,
  source_id text NOT NULL REFERENCES public.data_sources(id) ON DELETE CASCADE,
  external_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_id, entity_type, external_id)
);
CREATE INDEX external_ids_entity_idx ON public.external_ids (entity_type, entity_id);

-- ===== Competitive entities =====
CREATE TABLE public.teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  short_name text,
  country text,
  logo_url text,
  source_id text REFERENCES public.data_sources(id),
  source_url text,
  fetched_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.players (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nickname text NOT NULL,
  slug text NOT NULL UNIQUE,
  real_name text,
  country text,
  source_id text REFERENCES public.data_sources(id),
  source_url text,
  fetched_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.rosters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  role text,
  is_standin boolean NOT NULL DEFAULT false,
  joined_at date,
  left_at date,
  confirmed boolean NOT NULL DEFAULT true,
  source_id text REFERENCES public.data_sources(id),
  source_url text,
  fetched_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rosters_team_idx ON public.rosters (team_id);

CREATE TABLE public.tournaments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  tier text,
  is_lan boolean,
  location text,
  start_at timestamptz,
  end_at timestamptz,
  source_id text REFERENCES public.data_sources(id),
  source_url text,
  fetched_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.maps (
  id text PRIMARY KEY,
  display_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.map_pool_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  map_id text NOT NULL REFERENCES public.maps(id) ON DELETE CASCADE,
  valid_from date NOT NULL,
  valid_until date,
  source_id text REFERENCES public.data_sources(id),
  source_url text
);

CREATE TABLE public.matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid REFERENCES public.tournaments(id) ON DELETE SET NULL,
  team1_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  team2_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  scheduled_at timestamptz,
  format public.match_format,
  status public.match_status NOT NULL DEFAULT 'upcoming',
  stage text,
  is_lan boolean,
  team1_score int,
  team2_score int,
  winner_team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  source_id text REFERENCES public.data_sources(id),
  source_url text,
  fetched_at timestamptz,
  live_updated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX matches_scheduled_idx ON public.matches (scheduled_at);
CREATE INDEX matches_status_idx ON public.matches (status);

CREATE TABLE public.match_maps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  map_id text REFERENCES public.maps(id),
  order_index int NOT NULL,
  veto_action public.veto_action,
  veto_team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  team1_score int,
  team2_score int,
  winner_team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  confirmed boolean NOT NULL DEFAULT false,
  source_id text REFERENCES public.data_sources(id),
  fetched_at timestamptz,
  UNIQUE (match_id, order_index)
);

CREATE TABLE public.team_statistics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  map_id text REFERENCES public.maps(id),
  period public.stat_period NOT NULL,
  as_of timestamptz NOT NULL,
  matches_played int,
  maps_played int,
  wins int,
  losses int,
  rounds_won int,
  rounds_lost int,
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  source_id text REFERENCES public.data_sources(id),
  source_url text,
  fetched_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX team_statistics_team_idx ON public.team_statistics (team_id, period, as_of DESC);

CREATE TABLE public.player_statistics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  map_id text REFERENCES public.maps(id),
  period public.stat_period NOT NULL,
  as_of timestamptz NOT NULL,
  maps_played int,
  rating numeric,
  adr numeric,
  kast numeric,
  impact numeric,
  opening_kills int,
  opening_deaths int,
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  source_id text REFERENCES public.data_sources(id),
  source_url text,
  fetched_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX player_statistics_player_idx ON public.player_statistics (player_id, period, as_of DESC);

-- ===== Model, predictions, backtests =====
CREATE TABLE public.model_versions (
  id text PRIMARY KEY,
  name text NOT NULL,
  description text,
  params jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'retired')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.predictions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  model_version_id text NOT NULL REFERENCES public.model_versions(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  is_pre_match boolean NOT NULL DEFAULT true,
  team1_win_prob numeric NOT NULL CHECK (team1_win_prob >= 0 AND team1_win_prob <= 1),
  team2_win_prob numeric NOT NULL CHECK (team2_win_prob >= 0 AND team2_win_prob <= 1),
  confidence numeric CHECK (confidence >= 0 AND confidence <= 1),
  score_distribution jsonb NOT NULL DEFAULT '{}'::jsonb,
  map_probabilities jsonb NOT NULL DEFAULT '[]'::jsonb,
  factors jsonb NOT NULL DEFAULT '[]'::jsonb,
  data_quality jsonb NOT NULL DEFAULT '{}'::jsonb,
  inputs_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  explanation text,
  actual_winner_team_id uuid REFERENCES public.teams(id),
  resolved_at timestamptz,
  brier numeric,
  log_loss numeric
);
CREATE INDEX predictions_match_idx ON public.predictions (match_id, created_at DESC);

-- Predictions are immutable: only outcome columns may change after insert.
CREATE OR REPLACE FUNCTION public.protect_prediction()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.team1_win_prob IS DISTINCT FROM OLD.team1_win_prob
    OR NEW.team2_win_prob IS DISTINCT FROM OLD.team2_win_prob
    OR NEW.confidence IS DISTINCT FROM OLD.confidence
    OR NEW.score_distribution IS DISTINCT FROM OLD.score_distribution
    OR NEW.map_probabilities IS DISTINCT FROM OLD.map_probabilities
    OR NEW.inputs_snapshot IS DISTINCT FROM OLD.inputs_snapshot
    OR NEW.model_version_id IS DISTINCT FROM OLD.model_version_id
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR NEW.match_id IS DISTINCT FROM OLD.match_id THEN
    RAISE EXCEPTION 'Previsões registradas são imutáveis; crie uma nova previsão.';
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER predictions_immutable BEFORE UPDATE ON public.predictions FOR EACH ROW EXECUTE FUNCTION public.protect_prediction();

-- Manual odds: separate table, only for comparison; never read by the model.
CREATE TABLE public.odds_comparisons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prediction_id uuid NOT NULL REFERENCES public.predictions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  bookmaker text,
  team1_odds numeric NOT NULL CHECK (team1_odds > 1),
  team2_odds numeric NOT NULL CHECK (team2_odds > 1),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.backtest_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  model_version_id text NOT NULL REFERENCES public.model_versions(id),
  evaluated_at timestamptz NOT NULL DEFAULT now(),
  train_until timestamptz,
  test_from timestamptz,
  test_until timestamptz,
  segment jsonb NOT NULL DEFAULT '{}'::jsonb,
  sample_size int NOT NULL,
  brier numeric,
  log_loss numeric,
  accuracy numeric,
  calibration jsonb NOT NULL DEFAULT '[]'::jsonb
);

-- ===== Grants + RLS for competitive / model tables =====
-- Read: any signed-in user. Write: admins (UI) and backend service role (sync jobs).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['external_ids','teams','players','rosters','tournaments','maps','map_pool_periods','matches','match_maps','team_statistics','player_statistics','model_versions','predictions','backtest_results']
  LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY "Signed-in read" ON public.%I FOR SELECT TO authenticated USING (true)', t);
    EXECUTE format('CREATE POLICY "Admins insert" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), ''admin''))', t);
    EXECUTE format('CREATE POLICY "Admins update" ON public.%I FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), ''admin'')) WITH CHECK (public.has_role(auth.uid(), ''admin''))', t);
    EXECUTE format('CREATE POLICY "Admins delete" ON public.%I FOR DELETE TO authenticated USING (public.has_role(auth.uid(), ''admin''))', t);
  END LOOP;
END $$;

CREATE TRIGGER teams_updated BEFORE UPDATE ON public.teams FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER players_updated BEFORE UPDATE ON public.players FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER tournaments_updated BEFORE UPDATE ON public.tournaments FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER matches_updated BEFORE UPDATE ON public.matches FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

GRANT SELECT, INSERT, DELETE ON public.odds_comparisons TO authenticated;
GRANT ALL ON public.odds_comparisons TO service_role;
ALTER TABLE public.odds_comparisons ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own odds select" ON public.odds_comparisons FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Own odds insert" ON public.odds_comparisons FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Own odds delete" ON public.odds_comparisons FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- ===== Provider registry (configuration metadata only, no competitive data) =====
INSERT INTO public.data_sources (id, name, kind, status, description, requires_license, license_note, base_url, capabilities, priority, enabled) VALUES
('pandascore', 'PandaScore', 'api', 'pending_config', 'API comercial de esports com endpoints de CS2 (partidas, equipes, jogadores, torneios). Candidata a fonte primária.', true, 'Requer conta e chave de API. Os planos definem quais estatísticas e dados ao vivo estão liberados.', 'https://api.pandascore.co', ARRAY['upcoming_matches','results','teams','rosters','tournaments'], 10, false),
('grid', 'GRID Esports', 'api', 'pending_config', 'Provedor oficial de dados de esports com telemetria e estatísticas detalhadas.', true, 'Acesso mediante contrato/licença com a GRID.', 'https://grid.gg', ARRAY['upcoming_matches','results','player_stats','team_stats','live'], 20, false),
('hltv', 'HLTV.org', 'scraper', 'blocked', 'Referência para verificação de partidas e estatísticas.', true, 'Coleta automatizada bloqueada: só será habilitada com autorização ou licença da HLTV. Nenhum dado é acessado.', 'https://www.hltv.org', ARRAY['upcoming_matches','results','team_stats','player_stats','rankings'], 90, false),
('firecrawl', 'Firecrawl', 'scraper', 'pending_config', 'Coleta de páginas públicas de sites compatíveis cujas regras permitam acesso automatizado.', false, 'Integração ainda não conectada. Só será usada em sites que permitam coleta automatizada.', 'https://firecrawl.dev', ARRAY['web_pages'], 50, false);
