-- Minimal local schema mirroring production columns (information_schema, 2026-11-09).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role BYPASSRLS; END IF;
END $$;
ALTER ROLE service_role BYPASSRLS;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;

CREATE TABLE teams (id uuid PRIMARY KEY);
CREATE TABLE matches (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, team1_id uuid, team2_id uuid, scheduled_at timestamptz,
  format text, status text DEFAULT 'upcoming', team1_score integer, team2_score integer, winner_team_id uuid, fetched_at timestamptz);
CREATE OR REPLACE FUNCTION public.derive_match_winner() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE needed integer; hi integer; lo integer;
BEGIN
  NEW.winner_team_id := NULL;
  IF NEW.status <> 'finished' OR NEW.team1_id IS NULL OR NEW.team2_id IS NULL OR NEW.team1_score IS NULL OR NEW.team2_score IS NULL
     OR NEW.team1_score = NEW.team2_score OR NEW.format IS NULL THEN RETURN NEW; END IF;
  needed := CASE NEW.format WHEN 'BO1' THEN 1 WHEN 'BO3' THEN 2 WHEN 'BO5' THEN 3 END;
  hi := greatest(NEW.team1_score, NEW.team2_score); lo := least(NEW.team1_score, NEW.team2_score);
  IF hi = needed AND lo >= 0 AND lo < needed THEN
    NEW.winner_team_id := CASE WHEN NEW.team1_score > NEW.team2_score THEN NEW.team1_id ELSE NEW.team2_id END;
  END IF;
  RETURN NEW;
END; $function$;
CREATE TRIGGER matches_derive_winner BEFORE INSERT OR UPDATE ON matches FOR EACH ROW EXECUTE FUNCTION derive_match_winner();

CREATE TABLE shadow_forecasts (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, match_id uuid NOT NULL, model_version text NOT NULL, model_role text NOT NULL,
  team1_id uuid NOT NULL, team2_id uuid NOT NULL, format text NOT NULL, scheduled_at timestamptz NOT NULL, created_at timestamptz DEFAULT now(),
  data_cutoff_at timestamptz NOT NULL, team1_prob numeric NOT NULL, chosen_team_id uuid, feature_hash text NOT NULL, coverage jsonb DEFAULT '{}',
  inputs jsonb DEFAULT '{}', outcome text DEFAULT 'pending' CHECK (outcome IN ('pending','settled','void')), team1_won boolean, winner_team_id uuid,
  settled_at timestamptz, settle_reason text);
CREATE TABLE predictions (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, match_id uuid NOT NULL REFERENCES matches(id) ON DELETE CASCADE, model_version_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), is_pre_match boolean NOT NULL DEFAULT true, team1_win_prob numeric NOT NULL, team2_win_prob numeric NOT NULL,
  confidence numeric, score_distribution jsonb DEFAULT '{}', map_probabilities jsonb DEFAULT '[]', factors jsonb DEFAULT '[]', data_quality jsonb DEFAULT '{}',
  inputs_snapshot jsonb DEFAULT '{}', explanation text, actual_winner_team_id uuid, resolved_at timestamptz, brier numeric, log_loss numeric);
CREATE TABLE pregame_opinions (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, match_id uuid NOT NULL, team1_id uuid NOT NULL, team2_id uuid NOT NULL,
  picked_team_id uuid, kind text NOT NULL DEFAULT 'recorded_model', basis text, inputs jsonb DEFAULT '{}', scheduled_at timestamptz NOT NULL,
  recorded_at timestamptz DEFAULT now(), outcome text DEFAULT 'pending');
CREATE TABLE value_bets_paper (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, opinion_id uuid NOT NULL, match_id uuid NOT NULL, picked_team_id uuid NOT NULL,
  basis text NOT NULL, model_p numeric NOT NULL, market_id text NOT NULL, entry_ask numeric NOT NULL, entry_bid numeric NOT NULL,
  entry_observed_at timestamptz NOT NULL, entry_source text NOT NULL, edge numeric NOT NULL, kelly_stake numeric NOT NULL, would_bet boolean NOT NULL,
  recorded_at timestamptz DEFAULT now(), closing_fair numeric, closing_observed_at timestamptz, clv numeric, outcome text, unit_pnl numeric,
  settled_at timestamptz, entry_ask_size numeric, market_fair numeric, flag text CHECK (flag IS NULL OR flag IN ('spread','divergence','line_against')),
  entry_policy text NOT NULL DEFAULT 'first_sight', line_ref_mid numeric, line_ref_at timestamptz, line_move numeric,
  CONSTRAINT value_bets_paper_flag_no_bet CHECK (flag IS NULL OR would_bet = false));
-- bank_bets as before 0130 (0130 adds p_used / market_p / beta_version and controlada-v3 to the check).
CREATE TABLE bank_bets (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, bank text NOT NULL, paper_bet_id uuid NOT NULL REFERENCES value_bets_paper(id) ON DELETE RESTRICT,
  match_id uuid NOT NULL REFERENCES matches(id) ON DELETE RESTRICT, picked_team_id uuid NOT NULL, entry_ask numeric NOT NULL CHECK (entry_ask > 0 AND entry_ask < 1),
  stake numeric NOT NULL CHECK (stake > 0), available_before numeric NOT NULL, recorded_at timestamptz NOT NULL DEFAULT now(), outcome text
  CHECK (outcome IS NULL OR outcome IN ('won','lost','void')), pnl numeric, settled_at timestamptz, UNIQUE (bank, paper_bet_id),
  CONSTRAINT bank_bets_bank_check CHECK (bank IN ('agressiva-v1','controlada-v1','agressiva-v2','controlada-v2')));
CREATE TABLE market_kickoff_snapshots (id serial PRIMARY KEY);
CREATE TABLE polymarket_odds_ticks (id serial PRIMARY KEY);
CREATE TABLE arena_picks (id serial PRIMARY KEY);
CREATE TABLE arena_coin_grants (id serial PRIMARY KEY);
CREATE TABLE fixture_schedule_changes (id serial PRIMARY KEY);
CREATE TABLE cito_webhook_events (id serial PRIMARY KEY);
CREATE TABLE cito_series_vetoes (id serial PRIMARY KEY);
CREATE TABLE cito_map_player_stats (id serial PRIMARY KEY);
CREATE TABLE cito_odds_observations (id serial PRIMARY KEY);
CREATE TABLE ledger_digests (day date PRIMARY KEY);
CREATE TABLE ledger_outcome_digests (day date PRIMARY KEY);
-- Write policies that 0140 drops (production pg_policies, 2026-11-09; quals simplified).
CREATE POLICY "Own arena picks insert" ON arena_picks FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Own arena picks select" ON arena_picks FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admins insert" ON predictions FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Admins update" ON predictions FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Admins delete" ON predictions FOR DELETE TO authenticated USING (true);
