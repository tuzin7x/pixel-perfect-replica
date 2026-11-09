-- CitoAPI Pro integration (prepared 2026-11-09; everything stays idle until the
-- owner buys the plan, sets CITO_API_KEY / CITO_WEBHOOK_SECRET and turns on
-- CITO_PRO_ENABLED). Internal plumbing: admin-only read, service role writes,
-- append-only (UPDATE/DELETE rejected by trigger), fetched_at stamped by the
-- server clock. Evaluation only: no pick, gate, stake or model reads these
-- tables; odds here never feed a model (AGENTS.md).
-- Licence (https://citoapi.com/terms/, read 2026-11-09): internal use, analytics and
-- research are permitted; redistribution as a feed/API, resale and use by or for a
-- sportsbook are not. So we keep only ids and the factual fields the pre-registered
-- tests need, never the raw payload, names beyond linking, photos or skins, and
-- nothing here is exported or shown publicly.

-- 1) Source row (external_ids.source_id and data_sync_logs.source_id reference it).
INSERT INTO public.data_sources(id,name,kind,status,description,requires_license,license_note,base_url,capabilities,priority,enabled)
VALUES('cito','CitoAPI CS2','api','pending_config',
 'Séries CS2 (ids para vínculo), e no plano Pro: veto, estatística por mapa e por jogador, odds de mercado e webhook. Só pesquisa/avaliação.',
 true,
 'Termos: uso interno, análise e pesquisa permitidos; proibido redistribuir como feed/API, revender ou usar por/para casa de apostas. Guardamos só ids e campos factuais necessários, nunca o payload.',
 'https://api.citoapi.com/api/v1',ARRAY['upcoming_matches','results','player_stats','live'],60,false)
ON CONFLICT(id) DO NOTHING;

-- 2) Provenance on cross-provider ids (AGENTS.md: every stored entity carries source_url and fetched_at).
-- Nullable: older PandaScore/FACEIT rows predate the columns.
ALTER TABLE public.external_ids ADD COLUMN IF NOT EXISTS source_url text;
ALTER TABLE public.external_ids ADD COLUMN IF NOT EXISTS fetched_at timestamptz;

-- 3) Webhook receipts. One row per Cito event id (same id on retries, replays and catch-ups).
CREATE TABLE IF NOT EXISTS public.cito_webhook_events (
  id bigserial PRIMARY KEY,
  event_id text NOT NULL UNIQUE CHECK (event_id ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  event text NOT NULL CHECK (event IN ('cs2.match.started','cs2.match.live_started','cs2.match.live_ended',
    'cs2.match.completed','cs2.map.started','cs2.map.completed')),
  cito_match_id text CHECK (cito_match_id ~ '^cs2-match-[0-9]{1,16}$'),
  cito_map_id text CHECK (cito_map_id ~ '^cs2-match-[0-9]{1,16}-map-[0-9]{1,2}$'),
  map_number smallint,
  map_name text CHECK (length(map_name) <= 40),
  team1_score smallint,
  team2_score smallint,
  winner_cito_team_id text CHECK (winner_cito_team_id ~ '^cs2-team-[0-9]{1,16}$'),
  ends_at timestamptz,
  event_timestamp timestamptz NOT NULL,
  delivery_attempt smallint,
  is_test boolean NOT NULL DEFAULT false,
  is_replay boolean NOT NULL DEFAULT false,
  is_catch_up boolean NOT NULL DEFAULT false,
  linked_match_id uuid REFERENCES public.matches(id) ON DELETE SET NULL,
  processing_status text NOT NULL DEFAULT 'received' CHECK (processing_status IN ('received','linked','unlinked','test','error')),
  error_code text CHECK (length(error_code) <= 60),
  processed_at timestamptz,
  received_at timestamptz NOT NULL DEFAULT now(),
  source_id text NOT NULL DEFAULT 'cito' CHECK (source_id = 'cito'),
  source_url text NOT NULL DEFAULT 'https://citoapi.com/docs/api/cs2/webhooks/',
  fetched_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cito_webhook_events_received ON public.cito_webhook_events (received_at DESC);
CREATE INDEX IF NOT EXISTS cito_webhook_events_match ON public.cito_webhook_events (cito_match_id, event_timestamp);

-- 4) Veto per series, as a dated OBSERVATION: known_at = when WE saw it (server clock).
-- The app inserts only vetoes that pass `vetoAcceptance` (engine/cito-pro.ts): live/finished
-- series or an explicit provider announcement time, a team on every ban/pick, no repeated
-- map, at least one ban and one pick (the /matches/upcoming placeholder never passes).
CREATE TABLE IF NOT EXISTS public.cito_series_vetoes (
  id bigserial PRIMARY KEY,
  cito_match_id text NOT NULL CHECK (cito_match_id ~ '^cs2-match-[0-9]{1,16}$'),
  match_id uuid REFERENCES public.matches(id) ON DELETE SET NULL,
  best_of smallint,
  cito_team1_id text CHECK (cito_team1_id ~ '^cs2-team-[0-9]{1,16}$'),
  cito_team2_id text CHECK (cito_team2_id ~ '^cs2-team-[0-9]{1,16}$'),
  series_status text NOT NULL CHECK (length(series_status) <= 30),
  steps jsonb NOT NULL CHECK (jsonb_typeof(steps) = 'array' AND jsonb_array_length(steps) BETWEEN 2 AND 12),
  veto_hash text NOT NULL CHECK (veto_hash ~ '^[0-9a-f]{64}$'),
  provider_announced_at timestamptz,
  kickoff_seen_at timestamptz,
  known_at timestamptz NOT NULL DEFAULT now(),
  source_id text NOT NULL DEFAULT 'cito' CHECK (source_id = 'cito'),
  source_url text NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cito_match_id, veto_hash)
);
CREATE INDEX IF NOT EXISTS cito_series_vetoes_match ON public.cito_series_vetoes (match_id, known_at);

-- 5) Per-map player lines of FINISHED maps, as of that game (never request-date aggregates
-- such as /lineup-stats or the nested career rating). Embargo for any use at t:
-- fetched_at <= t AND series_started_at + 24h <= t (`citoLinesAsOf`).
CREATE TABLE IF NOT EXISTS public.cito_map_player_stats (
  id bigserial PRIMARY KEY,
  cito_match_id text NOT NULL CHECK (cito_match_id ~ '^cs2-match-[0-9]{1,16}$'),
  cito_map_id text NOT NULL CHECK (cito_map_id ~ '^cs2-match-[0-9]{1,16}-map-[0-9]{1,2}$'),
  match_id uuid REFERENCES public.matches(id) ON DELETE SET NULL,
  map_number smallint NOT NULL,
  map_name text NOT NULL CHECK (length(map_name) <= 40),
  series_started_at timestamptz NOT NULL,
  map_started_at timestamptz,
  map_ended_at timestamptz,
  map_winner_cito_team_id text,
  map_team1_score smallint,
  map_team2_score smallint,
  cito_player_id text NOT NULL CHECK (cito_player_id ~ '^cs2-player-[0-9]{1,16}$'),
  cito_team_id text NOT NULL CHECK (cito_team_id ~ '^cs2-team-[0-9]{1,16}$'),
  kills smallint, deaths smallint, assists smallint,
  adr real, kast real CHECK (kast IS NULL OR kast BETWEEN 0 AND 1), rating real, rating_version text,
  headshots smallint, first_kills smallint, first_deaths smallint,
  source_id text NOT NULL DEFAULT 'cito' CHECK (source_id = 'cito'),
  source_url text NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cito_map_id, cito_player_id)
);
CREATE INDEX IF NOT EXISTS cito_map_player_stats_player ON public.cito_map_player_stats (cito_player_id, series_started_at);
CREATE INDEX IF NOT EXISTS cito_map_player_stats_team ON public.cito_map_player_stats (cito_team_id, series_started_at);

-- 6) Odds quotes with their observation time (Cito documents its CS2 odds as
-- `provider: prediction_market`; `provider` is kept so other books stay distinguishable).
CREATE TABLE IF NOT EXISTS public.cito_odds_observations (
  id bigserial PRIMARY KEY,
  cito_match_id text NOT NULL CHECK (cito_match_id ~ '^cs2-match-[0-9]{1,16}$'),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  odds_key text NOT NULL CHECK (length(odds_key) <= 80),
  provider text NOT NULL CHECK (length(provider) <= 40),
  market text NOT NULL CHECK (market ~ '^(h2h|map_h2h_[1-9])$'),
  team1_odds real NOT NULL CHECK (team1_odds > 1),
  team2_odds real NOT NULL CHECK (team2_odds > 1),
  team1_implied real, team2_implied real,
  best_bid real, best_ask real, spread real, liquidity_usd real,
  market_status text CHECK (length(market_status) <= 20),
  swapped boolean NOT NULL,
  captured_at timestamptz NOT NULL,
  scheduled_at timestamptz NOT NULL,
  source_id text NOT NULL DEFAULT 'cito' CHECK (source_id = 'cito'),
  source_url text NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cito_match_id, odds_key, captured_at)
);
CREATE INDEX IF NOT EXISTS cito_odds_observations_match ON public.cito_odds_observations (match_id, captured_at);

-- Grants and RLS: admins read, service role writes, nobody else.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['cito_webhook_events','cito_series_vetoes','cito_map_player_stats','cito_odds_observations'] LOOP
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE public.%I TO service_role', t || '_id_seq');
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "Admins read %s" ON public.%I', t, t);
    EXECUTE format('CREATE POLICY "Admins read %s" ON public.%I FOR SELECT TO authenticated USING (public.has_role(auth.uid(), ''admin''))', t, t);
  END LOOP;
END $$;

-- Append-only guards. Insert stamps the server clock; nothing is ever deleted.
CREATE OR REPLACE FUNCTION public.guard_cito_append_only()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'cito_row_immutable' USING ERRCODE = 'check_violation'; END IF;
  NEW.fetched_at := now();
  IF TG_TABLE_NAME = 'cito_series_vetoes' THEN NEW.known_at := now(); END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS cito_series_vetoes_guard ON public.cito_series_vetoes;
CREATE TRIGGER cito_series_vetoes_guard BEFORE INSERT OR UPDATE OR DELETE ON public.cito_series_vetoes
  FOR EACH ROW EXECUTE FUNCTION public.guard_cito_append_only();
DROP TRIGGER IF EXISTS cito_map_player_stats_guard ON public.cito_map_player_stats;
CREATE TRIGGER cito_map_player_stats_guard BEFORE INSERT OR UPDATE OR DELETE ON public.cito_map_player_stats
  FOR EACH ROW EXECUTE FUNCTION public.guard_cito_append_only();

-- Odds: only quotes captured before the start of a fixture that has not started.
CREATE OR REPLACE FUNCTION public.guard_cito_odds_observation()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE m record;
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'cito_odds_immutable' USING ERRCODE = 'check_violation'; END IF;
  SELECT status, scheduled_at INTO m FROM public.matches WHERE id = NEW.match_id;
  IF NOT FOUND OR m.status::text NOT IN ('upcoming','postponed') THEN
    RAISE EXCEPTION 'cito_odds_after_start' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.captured_at > now() + interval '1 minute' THEN
    RAISE EXCEPTION 'cito_odds_future' USING ERRCODE = 'check_violation';
  END IF;
  NEW.scheduled_at := m.scheduled_at;
  NEW.fetched_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS cito_odds_observations_guard ON public.cito_odds_observations;
CREATE TRIGGER cito_odds_observations_guard BEFORE INSERT OR UPDATE OR DELETE ON public.cito_odds_observations
  FOR EACH ROW EXECUTE FUNCTION public.guard_cito_odds_observation();

-- Webhook receipts: insert stamps the clock; one fill-once processing update
-- (status received -> linked/unlinked/test/error, linked_match_id, processed_at,
-- error_code); every other column is frozen; no delete.
CREATE OR REPLACE FUNCTION public.guard_cito_webhook_event()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.received_at := now(); NEW.fetched_at := now();
    NEW.processing_status := CASE WHEN NEW.is_test THEN 'test' ELSE 'received' END;
    NEW.linked_match_id := NULL; NEW.processed_at := NULL; NEW.error_code := NULL;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'cito_webhook_event_immutable' USING ERRCODE = 'check_violation'; END IF;
  IF OLD.processing_status <> 'received' OR NEW.processing_status NOT IN ('linked','unlinked','error')
     OR (to_jsonb(NEW) - ARRAY['processing_status','linked_match_id','processed_at','error_code'])
        IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['processing_status','linked_match_id','processed_at','error_code']) THEN
    RAISE EXCEPTION 'cito_webhook_event_immutable' USING ERRCODE = 'check_violation';
  END IF;
  NEW.processed_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS cito_webhook_events_guard ON public.cito_webhook_events;
CREATE TRIGGER cito_webhook_events_guard BEFORE INSERT OR UPDATE OR DELETE ON public.cito_webhook_events
  FOR EACH ROW EXECUTE FUNCTION public.guard_cito_webhook_event();

NOTIFY pgrst, 'reload schema';
