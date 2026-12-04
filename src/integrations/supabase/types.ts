export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      account_approvals: {
        Row: {
          decided_at: string | null
          decided_by: string | null
          email: string | null
          fetched_at: string
          requested_at: string
          source_id: string
          source_url: string | null
          status: string
          user_id: string
        }
        Insert: {
          decided_at?: string | null
          decided_by?: string | null
          email?: string | null
          fetched_at?: string
          requested_at?: string
          source_id?: string
          source_url?: string | null
          status?: string
          user_id: string
        }
        Update: {
          decided_at?: string | null
          decided_by?: string | null
          email?: string | null
          fetched_at?: string
          requested_at?: string
          source_id?: string
          source_url?: string | null
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      alert_deliveries: {
        Row: {
          alert_key: string
          channel: string
          detail: string | null
          ok: boolean
          sent_at: string
        }
        Insert: {
          alert_key: string
          channel: string
          detail?: string | null
          ok: boolean
          sent_at?: string
        }
        Update: {
          alert_key?: string
          channel?: string
          detail?: string | null
          ok?: boolean
          sent_at?: string
        }
        Relationships: []
      }
      alert_reads: {
        Row: {
          alert_key: string
          read_at: string
          user_id: string
        }
        Insert: {
          alert_key: string
          read_at?: string
          user_id: string
        }
        Update: {
          alert_key?: string
          read_at?: string
          user_id?: string
        }
        Relationships: []
      }
      arena_coin_claims: {
        Row: {
          amount: number
          claim_day: string
          created_at: string
          id: string
          user_id: string
        }
        Insert: {
          amount?: number
          claim_day: string
          created_at?: string
          id?: string
          user_id: string
        }
        Update: {
          amount?: number
          claim_day?: string
          created_at?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "arena_coin_claims_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      arena_coin_grants: {
        Row: {
          amount: number
          created_at: string
          granted_by: string | null
          id: string
          note: string | null
          user_id: string
        }
        Insert: {
          amount: number
          created_at?: string
          granted_by?: string | null
          id?: string
          note?: string | null
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          granted_by?: string | null
          id?: string
          note?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "arena_coin_grants_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      arena_picks: {
        Row: {
          created_at: string
          format: string
          id: string
          idempotency_key: string
          match_id: string
          odds_captured_at: string | null
          odds_decimal: number | null
          odds_source: string | null
          odds_status: string
          outcome: string
          picked_team_id: string
          rules_version: string
          scheduled_at: string
          settle_reason: string | null
          settled_at: string | null
          stake_coins: number | null
          stake_units: number
          team1_id: string
          team2_id: string
          tournament_id: string | null
          user_id: string
          winner_team_id: string | null
        }
        Insert: {
          created_at?: string
          format: string
          id?: string
          idempotency_key: string
          match_id: string
          odds_captured_at?: string | null
          odds_decimal?: number | null
          odds_source?: string | null
          odds_status?: string
          outcome?: string
          picked_team_id: string
          rules_version?: string
          scheduled_at: string
          settle_reason?: string | null
          settled_at?: string | null
          stake_coins?: number | null
          stake_units: number
          team1_id: string
          team2_id: string
          tournament_id?: string | null
          user_id: string
          winner_team_id?: string | null
        }
        Update: {
          created_at?: string
          format?: string
          id?: string
          idempotency_key?: string
          match_id?: string
          odds_captured_at?: string | null
          odds_decimal?: number | null
          odds_source?: string | null
          odds_status?: string
          outcome?: string
          picked_team_id?: string
          rules_version?: string
          scheduled_at?: string
          settle_reason?: string | null
          settled_at?: string | null
          stake_coins?: number | null
          stake_units?: number
          team1_id?: string
          team2_id?: string
          tournament_id?: string | null
          user_id?: string
          winner_team_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "arena_picks_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "arena_picks_picked_team_id_fkey"
            columns: ["picked_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "arena_picks_team1_id_fkey"
            columns: ["team1_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "arena_picks_team2_id_fkey"
            columns: ["team2_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "arena_picks_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "arena_picks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "arena_picks_winner_team_id_fkey"
            columns: ["winner_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      arena_profiles: {
        Row: {
          avatar_id: string
          avatar_path: string | null
          created_at: string
          nickname: string
          nickname_changed_at: string
          rules_version: string
          updated_at: string
          user_id: string
          visibility: string
        }
        Insert: {
          avatar_id?: string
          avatar_path?: string | null
          created_at?: string
          nickname: string
          nickname_changed_at?: string
          rules_version?: string
          updated_at?: string
          user_id: string
          visibility?: string
        }
        Update: {
          avatar_id?: string
          avatar_path?: string | null
          created_at?: string
          nickname?: string
          nickname_changed_at?: string
          rules_version?: string
          updated_at?: string
          user_id?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "arena_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      awpy_demo_reports: {
        Row: {
          demo_sha256: string
          id: string
          imported_at: string
          kill_count: number
          map_name: string
          match_id: string
          parsed_at: string
          player_stats: Json
          round_count: number
          source: string
          uploaded_by: string | null
        }
        Insert: {
          demo_sha256: string
          id?: string
          imported_at?: string
          kill_count: number
          map_name: string
          match_id: string
          parsed_at: string
          player_stats: Json
          round_count: number
          source?: string
          uploaded_by?: string | null
        }
        Update: {
          demo_sha256?: string
          id?: string
          imported_at?: string
          kill_count?: number
          map_name?: string
          match_id?: string
          parsed_at?: string
          player_stats?: Json
          round_count?: number
          source?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "awpy_demo_reports_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      awpy_team_attestations: {
        Row: {
          attested_at: string
          attested_by: string | null
          id: string
          match_id: string
          report_id: string
          team1_adr: number | null
          team1_id: string
          team1_kast: number | null
          team1_steam_ids: string[]
          team2_adr: number | null
          team2_id: string
          team2_kast: number | null
          team2_steam_ids: string[]
        }
        Insert: {
          attested_at?: string
          attested_by?: string | null
          id?: string
          match_id: string
          report_id: string
          team1_adr?: number | null
          team1_id: string
          team1_kast?: number | null
          team1_steam_ids: string[]
          team2_adr?: number | null
          team2_id: string
          team2_kast?: number | null
          team2_steam_ids: string[]
        }
        Update: {
          attested_at?: string
          attested_by?: string | null
          id?: string
          match_id?: string
          report_id?: string
          team1_adr?: number | null
          team1_id?: string
          team1_kast?: number | null
          team1_steam_ids?: string[]
          team2_adr?: number | null
          team2_id?: string
          team2_kast?: number | null
          team2_steam_ids?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "awpy_team_attestations_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "awpy_team_attestations_report_id_fkey"
            columns: ["report_id"]
            isOneToOne: true
            referencedRelation: "awpy_demo_reports"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "awpy_team_attestations_team1_id_fkey"
            columns: ["team1_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "awpy_team_attestations_team2_id_fkey"
            columns: ["team2_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      backtest_results: {
        Row: {
          accuracy: number | null
          brier: number | null
          calibration: Json
          evaluated_at: string
          id: string
          log_loss: number | null
          model_version_id: string
          sample_size: number
          segment: Json
          test_from: string | null
          test_until: string | null
          train_until: string | null
        }
        Insert: {
          accuracy?: number | null
          brier?: number | null
          calibration?: Json
          evaluated_at?: string
          id?: string
          log_loss?: number | null
          model_version_id: string
          sample_size: number
          segment?: Json
          test_from?: string | null
          test_until?: string | null
          train_until?: string | null
        }
        Update: {
          accuracy?: number | null
          brier?: number | null
          calibration?: Json
          evaluated_at?: string
          id?: string
          log_loss?: number | null
          model_version_id?: string
          sample_size?: number
          segment?: Json
          test_from?: string | null
          test_until?: string | null
          train_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "backtest_results_model_version_id_fkey"
            columns: ["model_version_id"]
            isOneToOne: false
            referencedRelation: "model_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_bets: {
        Row: {
          available_before: number
          bank: string
          beta_version: string | null
          entry_ask: number
          id: string
          market_p: number | null
          match_id: string
          outcome: string | null
          p_used: number | null
          paper_bet_id: string
          picked_team_id: string
          pnl: number | null
          recorded_at: string
          settled_at: string | null
          stake: number
        }
        Insert: {
          available_before: number
          bank: string
          beta_version?: string | null
          entry_ask: number
          id?: string
          market_p?: number | null
          match_id: string
          outcome?: string | null
          p_used?: number | null
          paper_bet_id: string
          picked_team_id: string
          pnl?: number | null
          recorded_at?: string
          settled_at?: string | null
          stake: number
        }
        Update: {
          available_before?: number
          bank?: string
          beta_version?: string | null
          entry_ask?: number
          id?: string
          market_p?: number | null
          match_id?: string
          outcome?: string | null
          p_used?: number | null
          paper_bet_id?: string
          picked_team_id?: string
          pnl?: number | null
          recorded_at?: string
          settled_at?: string | null
          stake?: number
        }
        Relationships: [
          {
            foreignKeyName: "bank_bets_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_bets_paper_bet_id_fkey"
            columns: ["paper_bet_id"]
            isOneToOne: false
            referencedRelation: "value_bets_paper"
            referencedColumns: ["id"]
          },
        ]
      }
      bot_catalog_signals: {
        Row: {
          event_id: string
          evidence: Json
          form_index: number | null
          id: string
          market_id: string
          matched_result_id: string | null
          mode: string
          outcome: string
          picked_team_id: string | null
          reason: string
          recorded_at: string
          scheduled_at: string
          settled_at: string | null
          source: string
          team1_id: string
          team1_name: string
          team2_id: string
          team2_name: string
          winner_team_id: string | null
        }
        Insert: {
          event_id: string
          evidence?: Json
          form_index?: number | null
          id?: string
          market_id: string
          matched_result_id?: string | null
          mode: string
          outcome?: string
          picked_team_id?: string | null
          reason: string
          recorded_at?: string
          scheduled_at: string
          settled_at?: string | null
          source?: string
          team1_id: string
          team1_name: string
          team2_id: string
          team2_name: string
          winner_team_id?: string | null
        }
        Update: {
          event_id?: string
          evidence?: Json
          form_index?: number | null
          id?: string
          market_id?: string
          matched_result_id?: string | null
          mode?: string
          outcome?: string
          picked_team_id?: string | null
          reason?: string
          recorded_at?: string
          scheduled_at?: string
          settled_at?: string | null
          source?: string
          team1_id?: string
          team1_name?: string
          team2_id?: string
          team2_name?: string
          winner_team_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bot_catalog_signals_matched_result_id_fkey"
            columns: ["matched_result_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bot_catalog_signals_picked_team_id_fkey"
            columns: ["picked_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bot_catalog_signals_team1_id_fkey"
            columns: ["team1_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bot_catalog_signals_team2_id_fkey"
            columns: ["team2_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bot_catalog_signals_winner_team_id_fkey"
            columns: ["winner_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      bot_pick_reviews: {
        Row: {
          analysis_version: string
          id: string
          match_id: string
          missing_evidence: Json
          observed: Json
          pick_id: string
          reviewed_at: string
          summary: string
        }
        Insert: {
          analysis_version?: string
          id?: string
          match_id: string
          missing_evidence?: Json
          observed?: Json
          pick_id: string
          reviewed_at?: string
          summary: string
        }
        Update: {
          analysis_version?: string
          id?: string
          match_id?: string
          missing_evidence?: Json
          observed?: Json
          pick_id?: string
          reviewed_at?: string
          summary?: string
        }
        Relationships: [
          {
            foreignKeyName: "bot_pick_reviews_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bot_pick_reviews_pick_id_fkey"
            columns: ["pick_id"]
            isOneToOne: true
            referencedRelation: "bot_picks"
            referencedColumns: ["id"]
          },
        ]
      }
      bot_picks: {
        Row: {
          actual_winner_team_id: string | null
          created_at: string
          evidence: Json
          expected_edge: number | null
          id: string
          match_id: string
          mode: string
          model_probability: number
          model_version: string
          odds_captured_at: string | null
          odds_decimal: number | null
          odds_source: string | null
          outcome: string
          predicted_team_id: string
          prediction_id: string
          profit_units: number | null
          reason: string
          scheduled_at: string
          settled_at: string | null
          stake_reason: string
          stake_units: number
        }
        Insert: {
          actual_winner_team_id?: string | null
          created_at?: string
          evidence?: Json
          expected_edge?: number | null
          id?: string
          match_id: string
          mode: string
          model_probability: number
          model_version: string
          odds_captured_at?: string | null
          odds_decimal?: number | null
          odds_source?: string | null
          outcome?: string
          predicted_team_id: string
          prediction_id: string
          profit_units?: number | null
          reason: string
          scheduled_at: string
          settled_at?: string | null
          stake_reason: string
          stake_units?: number
        }
        Update: {
          actual_winner_team_id?: string | null
          created_at?: string
          evidence?: Json
          expected_edge?: number | null
          id?: string
          match_id?: string
          mode?: string
          model_probability?: number
          model_version?: string
          odds_captured_at?: string | null
          odds_decimal?: number | null
          odds_source?: string | null
          outcome?: string
          predicted_team_id?: string
          prediction_id?: string
          profit_units?: number | null
          reason?: string
          scheduled_at?: string
          settled_at?: string | null
          stake_reason?: string
          stake_units?: number
        }
        Relationships: [
          {
            foreignKeyName: "bot_picks_actual_winner_team_id_fkey"
            columns: ["actual_winner_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bot_picks_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bot_picks_predicted_team_id_fkey"
            columns: ["predicted_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bot_picks_prediction_id_fkey"
            columns: ["prediction_id"]
            isOneToOne: false
            referencedRelation: "predictions"
            referencedColumns: ["id"]
          },
        ]
      }
      cito_map_player_stats: {
        Row: {
          adr: number | null
          assists: number | null
          cito_map_id: string
          cito_match_id: string
          cito_player_id: string
          cito_team_id: string
          deaths: number | null
          fetched_at: string
          first_deaths: number | null
          first_kills: number | null
          headshots: number | null
          id: number
          kast: number | null
          kills: number | null
          map_ended_at: string | null
          map_name: string
          map_number: number
          map_started_at: string | null
          map_team1_score: number | null
          map_team2_score: number | null
          map_winner_cito_team_id: string | null
          match_id: string | null
          rating: number | null
          rating_version: string | null
          series_started_at: string
          source_id: string
          source_url: string
        }
        Insert: {
          adr?: number | null
          assists?: number | null
          cito_map_id: string
          cito_match_id: string
          cito_player_id: string
          cito_team_id: string
          deaths?: number | null
          fetched_at?: string
          first_deaths?: number | null
          first_kills?: number | null
          headshots?: number | null
          id?: number
          kast?: number | null
          kills?: number | null
          map_ended_at?: string | null
          map_name: string
          map_number: number
          map_started_at?: string | null
          map_team1_score?: number | null
          map_team2_score?: number | null
          map_winner_cito_team_id?: string | null
          match_id?: string | null
          rating?: number | null
          rating_version?: string | null
          series_started_at: string
          source_id?: string
          source_url: string
        }
        Update: {
          adr?: number | null
          assists?: number | null
          cito_map_id?: string
          cito_match_id?: string
          cito_player_id?: string
          cito_team_id?: string
          deaths?: number | null
          fetched_at?: string
          first_deaths?: number | null
          first_kills?: number | null
          headshots?: number | null
          id?: number
          kast?: number | null
          kills?: number | null
          map_ended_at?: string | null
          map_name?: string
          map_number?: number
          map_started_at?: string | null
          map_team1_score?: number | null
          map_team2_score?: number | null
          map_winner_cito_team_id?: string | null
          match_id?: string | null
          rating?: number | null
          rating_version?: string | null
          series_started_at?: string
          source_id?: string
          source_url?: string
        }
        Relationships: [
          {
            foreignKeyName: "cito_map_player_stats_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      cito_odds_observations: {
        Row: {
          best_ask: number | null
          best_bid: number | null
          captured_at: string
          cito_match_id: string
          fetched_at: string
          id: number
          liquidity_usd: number | null
          market: string
          market_status: string | null
          match_id: string
          odds_key: string
          provider: string
          scheduled_at: string
          source_id: string
          source_url: string
          spread: number | null
          swapped: boolean
          team1_implied: number | null
          team1_odds: number
          team2_implied: number | null
          team2_odds: number
        }
        Insert: {
          best_ask?: number | null
          best_bid?: number | null
          captured_at: string
          cito_match_id: string
          fetched_at?: string
          id?: number
          liquidity_usd?: number | null
          market: string
          market_status?: string | null
          match_id: string
          odds_key: string
          provider: string
          scheduled_at: string
          source_id?: string
          source_url: string
          spread?: number | null
          swapped: boolean
          team1_implied?: number | null
          team1_odds: number
          team2_implied?: number | null
          team2_odds: number
        }
        Update: {
          best_ask?: number | null
          best_bid?: number | null
          captured_at?: string
          cito_match_id?: string
          fetched_at?: string
          id?: number
          liquidity_usd?: number | null
          market?: string
          market_status?: string | null
          match_id?: string
          odds_key?: string
          provider?: string
          scheduled_at?: string
          source_id?: string
          source_url?: string
          spread?: number | null
          swapped?: boolean
          team1_implied?: number | null
          team1_odds?: number
          team2_implied?: number | null
          team2_odds?: number
        }
        Relationships: [
          {
            foreignKeyName: "cito_odds_observations_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      cito_series_vetoes: {
        Row: {
          best_of: number | null
          cito_match_id: string
          cito_team1_id: string | null
          cito_team2_id: string | null
          fetched_at: string
          id: number
          kickoff_seen_at: string | null
          known_at: string
          match_id: string | null
          provider_announced_at: string | null
          series_status: string
          source_id: string
          source_url: string
          steps: Json
          veto_hash: string
        }
        Insert: {
          best_of?: number | null
          cito_match_id: string
          cito_team1_id?: string | null
          cito_team2_id?: string | null
          fetched_at?: string
          id?: number
          kickoff_seen_at?: string | null
          known_at?: string
          match_id?: string | null
          provider_announced_at?: string | null
          series_status: string
          source_id?: string
          source_url: string
          steps: Json
          veto_hash: string
        }
        Update: {
          best_of?: number | null
          cito_match_id?: string
          cito_team1_id?: string | null
          cito_team2_id?: string | null
          fetched_at?: string
          id?: number
          kickoff_seen_at?: string | null
          known_at?: string
          match_id?: string | null
          provider_announced_at?: string | null
          series_status?: string
          source_id?: string
          source_url?: string
          steps?: Json
          veto_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "cito_series_vetoes_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      cito_webhook_events: {
        Row: {
          cito_map_id: string | null
          cito_match_id: string | null
          delivery_attempt: number | null
          ends_at: string | null
          error_code: string | null
          event: string
          event_id: string
          event_timestamp: string
          fetched_at: string
          id: number
          is_catch_up: boolean
          is_replay: boolean
          is_test: boolean
          linked_match_id: string | null
          map_name: string | null
          map_number: number | null
          processed_at: string | null
          processing_status: string
          received_at: string
          source_id: string
          source_url: string
          team1_score: number | null
          team2_score: number | null
          winner_cito_team_id: string | null
        }
        Insert: {
          cito_map_id?: string | null
          cito_match_id?: string | null
          delivery_attempt?: number | null
          ends_at?: string | null
          error_code?: string | null
          event: string
          event_id: string
          event_timestamp: string
          fetched_at?: string
          id?: number
          is_catch_up?: boolean
          is_replay?: boolean
          is_test?: boolean
          linked_match_id?: string | null
          map_name?: string | null
          map_number?: number | null
          processed_at?: string | null
          processing_status?: string
          received_at?: string
          source_id?: string
          source_url?: string
          team1_score?: number | null
          team2_score?: number | null
          winner_cito_team_id?: string | null
        }
        Update: {
          cito_map_id?: string | null
          cito_match_id?: string | null
          delivery_attempt?: number | null
          ends_at?: string | null
          error_code?: string | null
          event?: string
          event_id?: string
          event_timestamp?: string
          fetched_at?: string
          id?: number
          is_catch_up?: boolean
          is_replay?: boolean
          is_test?: boolean
          linked_match_id?: string | null
          map_name?: string | null
          map_number?: number | null
          processed_at?: string | null
          processing_status?: string
          received_at?: string
          source_id?: string
          source_url?: string
          team1_score?: number | null
          team2_score?: number | null
          winner_cito_team_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cito_webhook_events_linked_match_id_fkey"
            columns: ["linked_match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      community_posts: {
        Row: {
          body: string
          created_at: string
          hidden_at: string | null
          id: string
          match_id: string | null
          user_id: string
        }
        Insert: {
          body: string
          created_at?: string
          hidden_at?: string | null
          id?: string
          match_id?: string | null
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          hidden_at?: string | null
          id?: string
          match_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_posts_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_posts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      copytrade_settings: {
        Row: {
          polymarket_address: string | null
          rules: Json
          updated_at: string
          user_id: string
        }
        Insert: {
          polymarket_address?: string | null
          rules?: Json
          updated_at?: string
          user_id: string
        }
        Update: {
          polymarket_address?: string | null
          rules?: Json
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      data_sources: {
        Row: {
          base_url: string | null
          capabilities: string[]
          created_at: string
          description: string | null
          enabled: boolean
          id: string
          kind: string
          last_error: string | null
          last_sync_at: string | null
          license_note: string | null
          name: string
          priority: number
          requires_license: boolean
          status: Database["public"]["Enums"]["source_status"]
          updated_at: string
        }
        Insert: {
          base_url?: string | null
          capabilities?: string[]
          created_at?: string
          description?: string | null
          enabled?: boolean
          id: string
          kind: string
          last_error?: string | null
          last_sync_at?: string | null
          license_note?: string | null
          name: string
          priority?: number
          requires_license?: boolean
          status?: Database["public"]["Enums"]["source_status"]
          updated_at?: string
        }
        Update: {
          base_url?: string | null
          capabilities?: string[]
          created_at?: string
          description?: string | null
          enabled?: boolean
          id?: string
          kind?: string
          last_error?: string | null
          last_sync_at?: string | null
          license_note?: string | null
          name?: string
          priority?: number
          requires_license?: boolean
          status?: Database["public"]["Enums"]["source_status"]
          updated_at?: string
        }
        Relationships: []
      }
      data_sync_logs: {
        Row: {
          details: Json
          error_message: string | null
          finished_at: string | null
          id: string
          items_fetched: number
          items_upserted: number
          job_type: string
          source_id: string
          started_at: string
          status: Database["public"]["Enums"]["sync_status"]
          triggered_by: string | null
        }
        Insert: {
          details?: Json
          error_message?: string | null
          finished_at?: string | null
          id?: string
          items_fetched?: number
          items_upserted?: number
          job_type: string
          source_id: string
          started_at?: string
          status?: Database["public"]["Enums"]["sync_status"]
          triggered_by?: string | null
        }
        Update: {
          details?: Json
          error_message?: string | null
          finished_at?: string | null
          id?: string
          items_fetched?: number
          items_upserted?: number
          job_type?: string
          source_id?: string
          started_at?: string
          status?: Database["public"]["Enums"]["sync_status"]
          triggered_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "data_sync_logs_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "data_sources"
            referencedColumns: ["id"]
          },
        ]
      }
      elite_entries: {
        Row: {
          condition_id: string
          created_at: string
          entered_at: string
          entry_key: string
          fetched_at: string
          id: string
          market: string | null
          match_id: string
          outcome: string | null
          pnl: number | null
          price: number
          rank_pnl: number | null
          side: string | null
          source_id: string
          source_url: string
          team: string | null
          usd: number
          username: string | null
          wallet: string
        }
        Insert: {
          condition_id: string
          created_at?: string
          entered_at: string
          entry_key: string
          fetched_at?: string
          id?: string
          market?: string | null
          match_id: string
          outcome?: string | null
          pnl?: number | null
          price: number
          rank_pnl?: number | null
          side?: string | null
          source_id?: string
          source_url: string
          team?: string | null
          usd: number
          username?: string | null
          wallet: string
        }
        Update: {
          condition_id?: string
          created_at?: string
          entered_at?: string
          entry_key?: string
          fetched_at?: string
          id?: string
          market?: string | null
          match_id?: string
          outcome?: string | null
          pnl?: number | null
          price?: number
          rank_pnl?: number | null
          side?: string | null
          source_id?: string
          source_url?: string
          team?: string | null
          usd?: number
          username?: string | null
          wallet?: string
        }
        Relationships: [
          {
            foreignKeyName: "elite_entries_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      enriched_model_audits: {
        Row: {
          awpy_samples: number
          baseline_brier: number | null
          distinct_teams: number | null
          eligible: boolean
          evaluated_at: string
          evaluated_on: string
          faceit_samples: number
          form_baseline_brier: number | null
          form_improvement_lower95: number | null
          holdout_count: number
          id: string
          improvement_lower95: number | null
          model_brier: number | null
          params: Json
          reason: string
          train_count: number
          version: string
        }
        Insert: {
          awpy_samples?: number
          baseline_brier?: number | null
          distinct_teams?: number | null
          eligible?: boolean
          evaluated_at?: string
          evaluated_on?: string
          faceit_samples?: number
          form_baseline_brier?: number | null
          form_improvement_lower95?: number | null
          holdout_count?: number
          id?: string
          improvement_lower95?: number | null
          model_brier?: number | null
          params?: Json
          reason: string
          train_count?: number
          version: string
        }
        Update: {
          awpy_samples?: number
          baseline_brier?: number | null
          distinct_teams?: number | null
          eligible?: boolean
          evaluated_at?: string
          evaluated_on?: string
          faceit_samples?: number
          form_baseline_brier?: number | null
          form_improvement_lower95?: number | null
          holdout_count?: number
          id?: string
          improvement_lower95?: number | null
          model_brier?: number | null
          params?: Json
          reason?: string
          train_count?: number
          version?: string
        }
        Relationships: []
      }
      external_ids: {
        Row: {
          created_at: string
          entity_id: string
          entity_type: string
          external_id: string
          fetched_at: string | null
          id: string
          source_id: string
          source_url: string | null
        }
        Insert: {
          created_at?: string
          entity_id: string
          entity_type: string
          external_id: string
          fetched_at?: string | null
          id?: string
          source_id: string
          source_url?: string | null
        }
        Update: {
          created_at?: string
          entity_id?: string
          entity_type?: string
          external_id?: string
          fetched_at?: string | null
          id?: string
          source_id?: string
          source_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "external_ids_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "data_sources"
            referencedColumns: ["id"]
          },
        ]
      }
      faceit_identity_reviews: {
        Row: {
          canonical_name: string
          entity_id: string
          evidence: string | null
          faceit_id: string
          faceit_name: string
          id: string
          kind: string
          source_url: string
          verification_method: string
          verified_at: string
          verified_by: string | null
        }
        Insert: {
          canonical_name: string
          entity_id: string
          evidence?: string | null
          faceit_id: string
          faceit_name: string
          id?: string
          kind: string
          source_url: string
          verification_method?: string
          verified_at?: string
          verified_by?: string | null
        }
        Update: {
          canonical_name?: string
          entity_id?: string
          evidence?: string | null
          faceit_id?: string
          faceit_name?: string
          id?: string
          kind?: string
          source_url?: string
          verification_method?: string
          verified_at?: string
          verified_by?: string | null
        }
        Relationships: []
      }
      faceit_match_observations: {
        Row: {
          best_of: number | null
          competition_id: string | null
          competition_name: string | null
          faceit_configured_at: string | null
          faceit_match_id: string
          faceit_scheduled_at: string | null
          faceit_started_at: string | null
          fetched_at: string
          id: number
          link_method: string | null
          maps_picked: string[]
          match_id: string | null
          obs_hash: string
          observed_at: string
          organizer_id: string | null
          roster1: Json
          roster2: Json
          source_id: string
          source_url: string
          status: string
          team1_name: string | null
          team2_name: string | null
        }
        Insert: {
          best_of?: number | null
          competition_id?: string | null
          competition_name?: string | null
          faceit_configured_at?: string | null
          faceit_match_id: string
          faceit_scheduled_at?: string | null
          faceit_started_at?: string | null
          fetched_at?: string
          id?: number
          link_method?: string | null
          maps_picked?: string[]
          match_id?: string | null
          obs_hash: string
          observed_at?: string
          organizer_id?: string | null
          roster1?: Json
          roster2?: Json
          source_id?: string
          source_url: string
          status: string
          team1_name?: string | null
          team2_name?: string | null
        }
        Update: {
          best_of?: number | null
          competition_id?: string | null
          competition_name?: string | null
          faceit_configured_at?: string | null
          faceit_match_id?: string
          faceit_scheduled_at?: string | null
          faceit_started_at?: string | null
          fetched_at?: string
          id?: number
          link_method?: string | null
          maps_picked?: string[]
          match_id?: string | null
          obs_hash?: string
          observed_at?: string
          organizer_id?: string | null
          roster1?: Json
          roster2?: Json
          source_id?: string
          source_url?: string
          status?: string
          team1_name?: string | null
          team2_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "faceit_match_observations_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      faceit_player_candidates: {
        Row: {
          discovered_at: string
          faceit_country: string | null
          faceit_nickname: string
          faceit_player_id: string
          faceit_url: string
          id: string
          pandascore_country: string | null
          pandascore_nickname: string
          pandascore_url: string
          player_id: string
          reason: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
        }
        Insert: {
          discovered_at?: string
          faceit_country?: string | null
          faceit_nickname: string
          faceit_player_id: string
          faceit_url: string
          id?: string
          pandascore_country?: string | null
          pandascore_nickname: string
          pandascore_url: string
          player_id: string
          reason?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Update: {
          discovered_at?: string
          faceit_country?: string | null
          faceit_nickname?: string
          faceit_player_id?: string
          faceit_url?: string
          id?: string
          pandascore_country?: string | null
          pandascore_nickname?: string
          pandascore_url?: string
          player_id?: string
          reason?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "faceit_player_candidates_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      faceit_player_snapshots: {
        Row: {
          elo: number | null
          faceit_player_id: string
          fetched_at: string | null
          id: string
          metrics: Json
          observed_at: string
          player_id: string
          skill_level: number | null
          source_id: string
          source_url: string
        }
        Insert: {
          elo?: number | null
          faceit_player_id: string
          fetched_at?: string | null
          id?: string
          metrics?: Json
          observed_at?: string
          player_id: string
          skill_level?: number | null
          source_id?: string
          source_url: string
        }
        Update: {
          elo?: number | null
          faceit_player_id?: string
          fetched_at?: string | null
          id?: string
          metrics?: Json
          observed_at?: string
          player_id?: string
          skill_level?: number | null
          source_id?: string
          source_url?: string
        }
        Relationships: [
          {
            foreignKeyName: "faceit_player_snapshots_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      faceit_team_snapshots: {
        Row: {
          faceit_team_id: string
          fetched_at: string | null
          id: string
          matches_played: number | null
          metrics: Json
          observed_at: string
          source_id: string
          source_url: string
          team_id: string
          win_rate: number | null
        }
        Insert: {
          faceit_team_id: string
          fetched_at?: string | null
          id?: string
          matches_played?: number | null
          metrics?: Json
          observed_at?: string
          source_id?: string
          source_url: string
          team_id: string
          win_rate?: number | null
        }
        Update: {
          faceit_team_id?: string
          fetched_at?: string | null
          id?: string
          matches_played?: number | null
          metrics?: Json
          observed_at?: string
          source_id?: string
          source_url?: string
          team_id?: string
          win_rate?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "faceit_team_snapshots_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      faceit_webhook_events: {
        Row: {
          dedupe_key: string
          demo_processing_authorized: boolean
          demo_urls: string[] | null
          entity_id: string
          error_code: string | null
          event: string
          event_timestamp: string | null
          faceit_event_id: string | null
          fetched_at: string | null
          id: string
          linked_match_id: string | null
          next_verify_at: string | null
          organizer_id: string | null
          processing_status: string
          received_at: string
          source_id: string
          source_url: string | null
          transaction_id: string | null
          verified_at: string | null
          verified_result: Json | null
          verify_attempts: number
        }
        Insert: {
          dedupe_key: string
          demo_processing_authorized?: boolean
          demo_urls?: string[] | null
          entity_id: string
          error_code?: string | null
          event: string
          event_timestamp?: string | null
          faceit_event_id?: string | null
          fetched_at?: string | null
          id?: string
          linked_match_id?: string | null
          next_verify_at?: string | null
          organizer_id?: string | null
          processing_status?: string
          received_at?: string
          source_id?: string
          source_url?: string | null
          transaction_id?: string | null
          verified_at?: string | null
          verified_result?: Json | null
          verify_attempts?: number
        }
        Update: {
          dedupe_key?: string
          demo_processing_authorized?: boolean
          demo_urls?: string[] | null
          entity_id?: string
          error_code?: string | null
          event?: string
          event_timestamp?: string | null
          faceit_event_id?: string | null
          fetched_at?: string | null
          id?: string
          linked_match_id?: string | null
          next_verify_at?: string | null
          organizer_id?: string | null
          processing_status?: string
          received_at?: string
          source_id?: string
          source_url?: string | null
          transaction_id?: string | null
          verified_at?: string | null
          verified_result?: Json | null
          verify_attempts?: number
        }
        Relationships: [
          {
            foreignKeyName: "faceit_webhook_events_linked_match_id_fkey"
            columns: ["linked_match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      feature_flags: {
        Row: {
          enabled: boolean
          key: string
          note: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          enabled: boolean
          key: string
          note?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          enabled?: boolean
          key?: string
          note?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      fix_paper_entries: {
        Row: {
          condition_id: string
          created_at: string
          entered_at: string
          fee_usd: number
          fetched_at: string
          id: string
          market_label: string
          match_id: string
          price: number
          score: number
          side: string
          source_id: string
          source_url: string
          stage: string
          stake_usd: number
          team: string
          version: string
        }
        Insert: {
          condition_id: string
          created_at?: string
          entered_at: string
          fee_usd?: number
          fetched_at?: string
          id?: string
          market_label: string
          match_id: string
          price: number
          score: number
          side: string
          source_id?: string
          source_url?: string
          stage: string
          stake_usd: number
          team: string
          version: string
        }
        Update: {
          condition_id?: string
          created_at?: string
          entered_at?: string
          fee_usd?: number
          fetched_at?: string
          id?: string
          market_label?: string
          match_id?: string
          price?: number
          score?: number
          side?: string
          source_id?: string
          source_url?: string
          stage?: string
          stake_usd?: number
          team?: string
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "fix_paper_entries_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      fix_snapshots: {
        Row: {
          as_of: string
          created_at: string
          fetched_at: string
          id: string
          level: string
          match_id: string
          model_version: string
          open_price_a: number | null
          reasons: Json
          score: number
          side: string | null
          source_id: string
          source_url: string
          stage: string
          total_usd: number
        }
        Insert: {
          as_of: string
          created_at?: string
          fetched_at?: string
          id?: string
          level: string
          match_id: string
          model_version: string
          open_price_a?: number | null
          reasons?: Json
          score: number
          side?: string | null
          source_id?: string
          source_url?: string
          stage: string
          total_usd?: number
        }
        Update: {
          as_of?: string
          created_at?: string
          fetched_at?: string
          id?: string
          level?: string
          match_id?: string
          model_version?: string
          open_price_a?: number | null
          reasons?: Json
          score?: number
          side?: string | null
          source_id?: string
          source_url?: string
          stage?: string
          total_usd?: number
        }
        Relationships: [
          {
            foreignKeyName: "fix_snapshots_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      fixture_schedule_changes: {
        Row: {
          fetched_at: string | null
          id: number
          match_id: string
          new_scheduled_at: string | null
          observed_at: string
          old_scheduled_at: string | null
          old_status: Database["public"]["Enums"]["match_status"] | null
          source: string
          source_id: string
          source_url: string | null
          status: Database["public"]["Enums"]["match_status"]
        }
        Insert: {
          fetched_at?: string | null
          id?: number
          match_id: string
          new_scheduled_at?: string | null
          observed_at?: string
          old_scheduled_at?: string | null
          old_status?: Database["public"]["Enums"]["match_status"] | null
          source?: string
          source_id?: string
          source_url?: string | null
          status: Database["public"]["Enums"]["match_status"]
        }
        Update: {
          fetched_at?: string | null
          id?: number
          match_id?: string
          new_scheduled_at?: string | null
          observed_at?: string
          old_scheduled_at?: string | null
          old_status?: Database["public"]["Enums"]["match_status"] | null
          source?: string
          source_id?: string
          source_url?: string | null
          status?: Database["public"]["Enums"]["match_status"]
        }
        Relationships: [
          {
            foreignKeyName: "fixture_schedule_changes_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      integrity_paper_entries: {
        Row: {
          close_price: number | null
          condition_id: string
          entered_at: string
          fetched_at: string
          id: string
          market_label: string
          match_id: string
          price: number
          profit_usd: number | null
          recorded_at: string
          result: string
          score: number
          settled_at: string | null
          side: string
          source_id: string
          source_url: string
          stage: string
          stake_usd: number
          team: string
          version: string
        }
        Insert: {
          close_price?: number | null
          condition_id: string
          entered_at: string
          fetched_at: string
          id?: string
          market_label: string
          match_id: string
          price: number
          profit_usd?: number | null
          recorded_at?: string
          result?: string
          score: number
          settled_at?: string | null
          side: string
          source_id?: string
          source_url?: string
          stage: string
          stake_usd: number
          team: string
          version: string
        }
        Update: {
          close_price?: number | null
          condition_id?: string
          entered_at?: string
          fetched_at?: string
          id?: string
          market_label?: string
          match_id?: string
          price?: number
          profit_usd?: number | null
          recorded_at?: string
          result?: string
          score?: number
          settled_at?: string | null
          side?: string
          source_id?: string
          source_url?: string
          stage?: string
          stake_usd?: number
          team?: string
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "integrity_paper_entries_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      integrity_snapshots: {
        Row: {
          as_of: string
          coverage: number | null
          fetched_at: string
          focus: string | null
          id: string
          match_id: string
          model_version: string
          recorded_at: string
          score: number
          sections: Json
          signals: Json
          source_id: string
          source_url: string
          stage: string
          total_usd: number
          trades_used: number
          verdict: string
        }
        Insert: {
          as_of: string
          coverage?: number | null
          fetched_at: string
          focus?: string | null
          id?: string
          match_id: string
          model_version: string
          recorded_at?: string
          score: number
          sections?: Json
          signals?: Json
          source_id?: string
          source_url?: string
          stage: string
          total_usd?: number
          trades_used?: number
          verdict: string
        }
        Update: {
          as_of?: string
          coverage?: number | null
          fetched_at?: string
          focus?: string | null
          id?: string
          match_id?: string
          model_version?: string
          recorded_at?: string
          score?: number
          sections?: Json
          signals?: Json
          source_id?: string
          source_url?: string
          stage?: string
          total_usd?: number
          trades_used?: number
          verdict?: string
        }
        Relationships: [
          {
            foreignKeyName: "integrity_snapshots_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      ledger_digests: {
        Row: {
          chain: string
          day: string
          digest: string
          opinions_count: number
          prev_chain: string
          sealed_at: string
        }
        Insert: {
          chain: string
          day: string
          digest: string
          opinions_count: number
          prev_chain: string
          sealed_at?: string
        }
        Update: {
          chain?: string
          day?: string
          digest?: string
          opinions_count?: number
          prev_chain?: string
          sealed_at?: string
        }
        Relationships: []
      }
      ledger_digests_v2: {
        Row: {
          chain: string
          day: string
          digest: string
          opinions_count: number
          prev_chain: string
          sealed_at: string
        }
        Insert: {
          chain: string
          day: string
          digest: string
          opinions_count: number
          prev_chain: string
          sealed_at?: string
        }
        Update: {
          chain?: string
          day?: string
          digest?: string
          opinions_count?: number
          prev_chain?: string
          sealed_at?: string
        }
        Relationships: []
      }
      ledger_outcome_digests: {
        Row: {
          chain: string
          day: string
          digest: string
          prev_chain: string
          sealed_at: string
          settled_count: number
        }
        Insert: {
          chain: string
          day: string
          digest: string
          prev_chain: string
          sealed_at?: string
          settled_count: number
        }
        Update: {
          chain?: string
          day?: string
          digest?: string
          prev_chain?: string
          sealed_at?: string
          settled_count?: number
        }
        Relationships: []
      }
      liquipedia_backfill_pages: {
        Row: {
          attempts: number
          discovered_at: string
          fetched_at: string | null
          maps_stored: number
          matches_found: number
          page_id: string | null
          parent_title: string | null
          revision_id: string | null
          source_id: string
          source_url: string | null
          status: string | null
          tier: string | null
          title: string
        }
        Insert: {
          attempts?: number
          discovered_at?: string
          fetched_at?: string | null
          maps_stored?: number
          matches_found?: number
          page_id?: string | null
          parent_title?: string | null
          revision_id?: string | null
          source_id?: string
          source_url?: string | null
          status?: string | null
          tier?: string | null
          title: string
        }
        Update: {
          attempts?: number
          discovered_at?: string
          fetched_at?: string | null
          maps_stored?: number
          matches_found?: number
          page_id?: string | null
          parent_title?: string | null
          revision_id?: string | null
          source_id?: string
          source_url?: string | null
          status?: string | null
          tier?: string | null
          title?: string
        }
        Relationships: []
      }
      liquipedia_backfill_state: {
        Row: {
          cursor: string | null
          done: boolean
          key: string
          updated_at: string
        }
        Insert: {
          cursor?: string | null
          done?: boolean
          key: string
          updated_at?: string
        }
        Update: {
          cursor?: string | null
          done?: boolean
          key?: string
          updated_at?: string
        }
        Relationships: []
      }
      liquipedia_map_pages: {
        Row: {
          discovered_at: string
          event_type: string | null
          last_fetched_at: string | null
          last_status: string | null
          latest_match_at: string | null
          matches_found: number
          page_id: string | null
          parent_title: string | null
          revision_id: string | null
          tier: string | null
          title: string
        }
        Insert: {
          discovered_at?: string
          event_type?: string | null
          last_fetched_at?: string | null
          last_status?: string | null
          latest_match_at?: string | null
          matches_found?: number
          page_id?: string | null
          parent_title?: string | null
          revision_id?: string | null
          tier?: string | null
          title: string
        }
        Update: {
          discovered_at?: string
          event_type?: string | null
          last_fetched_at?: string | null
          last_status?: string | null
          latest_match_at?: string | null
          matches_found?: number
          page_id?: string | null
          parent_title?: string | null
          revision_id?: string | null
          tier?: string | null
          title?: string
        }
        Relationships: []
      }
      liquipedia_map_results: {
        Row: {
          best_of: number | null
          fetched_at: string
          id: string
          map_index: number
          map_name: string
          match_key: string
          page_title: string
          parser_version: string
          played_at: string | null
          revision_id: string
          score1: number
          score2: number
          source_id: string
          source_url: string
          team1_name: string
          team2_name: string
        }
        Insert: {
          best_of?: number | null
          fetched_at?: string
          id?: string
          map_index: number
          map_name: string
          match_key: string
          page_title: string
          parser_version: string
          played_at?: string | null
          revision_id: string
          score1: number
          score2: number
          source_id?: string
          source_url: string
          team1_name: string
          team2_name: string
        }
        Update: {
          best_of?: number | null
          fetched_at?: string
          id?: string
          map_index?: number
          map_name?: string
          match_key?: string
          page_title?: string
          parser_version?: string
          played_at?: string | null
          revision_id?: string
          score1?: number
          score2?: number
          source_id?: string
          source_url?: string
          team1_name?: string
          team2_name?: string
        }
        Relationships: []
      }
      liquipedia_map_vetoes: {
        Row: {
          action: string
          fetched_at: string
          id: string
          map_name: string
          match_key: string
          opponent_name: string
          page_title: string
          played_at: string | null
          round: number
          source_id: string
          source_url: string | null
          team_name: string
        }
        Insert: {
          action: string
          fetched_at?: string
          id?: string
          map_name: string
          match_key: string
          opponent_name: string
          page_title: string
          played_at?: string | null
          round: number
          source_id?: string
          source_url?: string | null
          team_name: string
        }
        Update: {
          action?: string
          fetched_at?: string
          id?: string
          map_name?: string
          match_key?: string
          opponent_name?: string
          page_title?: string
          played_at?: string | null
          round?: number
          source_id?: string
          source_url?: string | null
          team_name?: string
        }
        Relationships: []
      }
      liquipedia_media_links: {
        Row: {
          author: string | null
          fetched_at: string
          id: number
          item_key: string
          kind: string | null
          language: string | null
          outlet: string | null
          page_title: string
          parser_version: string
          player: string | null
          published_on: string
          revision_id: string | null
          source_id: string
          source_url: string
          team_name: string
          title: string
          url: string
        }
        Insert: {
          author?: string | null
          fetched_at?: string
          id?: number
          item_key?: string
          kind?: string | null
          language?: string | null
          outlet?: string | null
          page_title: string
          parser_version: string
          player?: string | null
          published_on: string
          revision_id?: string | null
          source_id?: string
          source_url: string
          team_name?: string
          title: string
          url: string
        }
        Update: {
          author?: string | null
          fetched_at?: string
          id?: number
          item_key?: string
          kind?: string | null
          language?: string | null
          outlet?: string | null
          page_title?: string
          parser_version?: string
          player?: string | null
          published_on?: string
          revision_id?: string | null
          source_id?: string
          source_url?: string
          team_name?: string
          title?: string
          url?: string
        }
        Relationships: []
      }
      liquipedia_roster_cache: {
        Row: {
          last_checked_at: string
          next_fetch_at: string
          snapshot_id: string
          team_id: string
          team_page_id: number
        }
        Insert: {
          last_checked_at: string
          next_fetch_at: string
          snapshot_id: string
          team_id: string
          team_page_id: number
        }
        Update: {
          last_checked_at?: string
          next_fetch_at?: string
          snapshot_id?: string
          team_id?: string
          team_page_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "liquipedia_roster_cache_snapshot_id_fkey"
            columns: ["snapshot_id"]
            isOneToOne: false
            referencedRelation: "liquipedia_roster_snapshots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "liquipedia_roster_cache_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: true
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      liquipedia_roster_control: {
        Row: {
          api_lease_until: string | null
          api_token: string | null
          job_lease_until: string | null
          job_token: string | null
          log_id: string | null
          next_request_at: string
          singleton: boolean
        }
        Insert: {
          api_lease_until?: string | null
          api_token?: string | null
          job_lease_until?: string | null
          job_token?: string | null
          log_id?: string | null
          next_request_at?: string
          singleton?: boolean
        }
        Update: {
          api_lease_until?: string | null
          api_token?: string | null
          job_lease_until?: string | null
          job_token?: string | null
          log_id?: string | null
          next_request_at?: string
          singleton?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "liquipedia_roster_control_log_id_fkey"
            columns: ["log_id"]
            isOneToOne: false
            referencedRelation: "data_sync_logs"
            referencedColumns: ["id"]
          },
        ]
      }
      liquipedia_roster_entries: {
        Row: {
          date_issues: string[]
          entry_index: number
          fetched_at: string
          id: string
          inactive_at: string | null
          inactive_precision: string
          inactive_raw: string
          joined_at: string | null
          joined_precision: string
          joined_raw: string
          left_at: string | null
          left_precision: string
          left_raw: string
          player_id: string | null
          player_page_id: number | null
          player_title: string
          role: string
          roster_status: string
          snapshot_id: string
          source_id: string
          source_url: string
        }
        Insert: {
          date_issues?: string[]
          entry_index: number
          fetched_at: string
          id?: string
          inactive_at?: string | null
          inactive_precision: string
          inactive_raw: string
          joined_at?: string | null
          joined_precision: string
          joined_raw: string
          left_at?: string | null
          left_precision: string
          left_raw: string
          player_id?: string | null
          player_page_id?: number | null
          player_title: string
          role: string
          roster_status: string
          snapshot_id: string
          source_id?: string
          source_url: string
        }
        Update: {
          date_issues?: string[]
          entry_index?: number
          fetched_at?: string
          id?: string
          inactive_at?: string | null
          inactive_precision?: string
          inactive_raw?: string
          joined_at?: string | null
          joined_precision?: string
          joined_raw?: string
          left_at?: string | null
          left_precision?: string
          left_raw?: string
          player_id?: string | null
          player_page_id?: number | null
          player_title?: string
          role?: string
          roster_status?: string
          snapshot_id?: string
          source_id?: string
          source_url?: string
        }
        Relationships: [
          {
            foreignKeyName: "liquipedia_roster_entries_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "liquipedia_roster_entries_snapshot_id_fkey"
            columns: ["snapshot_id"]
            isOneToOne: false
            referencedRelation: "liquipedia_roster_snapshots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "liquipedia_roster_entries_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "data_sources"
            referencedColumns: ["id"]
          },
        ]
      }
      liquipedia_roster_snapshots: {
        Row: {
          attribution: string
          content_hash: string
          created_at: string
          entry_count: number
          fetched_at: string
          id: string
          license: string
          license_url: string
          page_title: string
          parse_status: string
          parser_version: string
          payload_hash: string
          revision_at: string
          revision_id: number
          source_id: string
          source_url: string
          team_id: string
          team_page_id: number
        }
        Insert: {
          attribution?: string
          content_hash: string
          created_at?: string
          entry_count: number
          fetched_at: string
          id?: string
          license?: string
          license_url?: string
          page_title: string
          parse_status: string
          parser_version: string
          payload_hash: string
          revision_at: string
          revision_id: number
          source_id?: string
          source_url: string
          team_id: string
          team_page_id: number
        }
        Update: {
          attribution?: string
          content_hash?: string
          created_at?: string
          entry_count?: number
          fetched_at?: string
          id?: string
          license?: string
          license_url?: string
          page_title?: string
          parse_status?: string
          parser_version?: string
          payload_hash?: string
          revision_at?: string
          revision_id?: number
          source_id?: string
          source_url?: string
          team_id?: string
          team_page_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "liquipedia_roster_snapshots_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "data_sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "liquipedia_roster_snapshots_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      liquipedia_team_aliases: {
        Row: {
          canonical_name: string
          resolved_at: string
          short_name: string
        }
        Insert: {
          canonical_name: string
          resolved_at?: string
          short_name: string
        }
        Update: {
          canonical_name?: string
          resolved_at?: string
          short_name?: string
        }
        Relationships: []
      }
      liquipedia_tournament_links: {
        Row: {
          candidates: Json
          liquipedia_title: string | null
          pandascore_name: string
          searched_at: string
          tier: string | null
        }
        Insert: {
          candidates?: Json
          liquipedia_title?: string | null
          pandascore_name: string
          searched_at?: string
          tier?: string | null
        }
        Update: {
          candidates?: Json
          liquipedia_title?: string | null
          pandascore_name?: string
          searched_at?: string
          tier?: string | null
        }
        Relationships: []
      }
      live_fills: {
        Row: {
          block_number: number
          block_time: string | null
          condition_id: string
          exchange: string
          fee_usd: number
          fetched_at: string
          id: string
          log_index: number
          match_id: string | null
          outcome: string | null
          outcome_index: number
          price: number
          received_at: string
          side: string
          size: number
          source_id: string
          source_url: string
          token_id: string
          tx_hash: string
          usd: number
          wallet: string
        }
        Insert: {
          block_number: number
          block_time?: string | null
          condition_id: string
          exchange: string
          fee_usd?: number
          fetched_at?: string
          id?: string
          log_index: number
          match_id?: string | null
          outcome?: string | null
          outcome_index: number
          price: number
          received_at?: string
          side: string
          size: number
          source_id?: string
          source_url: string
          token_id: string
          tx_hash: string
          usd: number
          wallet: string
        }
        Update: {
          block_number?: number
          block_time?: string | null
          condition_id?: string
          exchange?: string
          fee_usd?: number
          fetched_at?: string
          id?: string
          log_index?: number
          match_id?: string | null
          outcome?: string | null
          outcome_index?: number
          price?: number
          received_at?: string
          side?: string
          size?: number
          source_id?: string
          source_url?: string
          token_id?: string
          tx_hash?: string
          usd?: number
          wallet?: string
        }
        Relationships: [
          {
            foreignKeyName: "live_fills_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      map_pool_periods: {
        Row: {
          fetched_at: string | null
          id: string
          map_id: string
          source_id: string | null
          source_url: string | null
          valid_from: string
          valid_until: string | null
        }
        Insert: {
          fetched_at?: string | null
          id?: string
          map_id: string
          source_id?: string | null
          source_url?: string | null
          valid_from: string
          valid_until?: string | null
        }
        Update: {
          fetched_at?: string | null
          id?: string
          map_id?: string
          source_id?: string | null
          source_url?: string | null
          valid_from?: string
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "map_pool_periods_map_id_fkey"
            columns: ["map_id"]
            isOneToOne: false
            referencedRelation: "maps"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "map_pool_periods_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "data_sources"
            referencedColumns: ["id"]
          },
        ]
      }
      maps: {
        Row: {
          created_at: string
          display_name: string
          id: string
        }
        Insert: {
          created_at?: string
          display_name: string
          id: string
        }
        Update: {
          created_at?: string
          display_name?: string
          id?: string
        }
        Relationships: []
      }
      market_kickoff_snapshots: {
        Row: {
          created_at: string
          fetched_at: string | null
          format: string
          id: string
          liquidity: string
          market_id: string
          market_url: string | null
          match_id: string
          observed_at: string
          scheduled_at: string
          source: string
          source_id: string
          source_url: string | null
          team1_ask: number | null
          team1_bid: number | null
          team1_id: string
          team2_ask: number | null
          team2_bid: number | null
          team2_id: string
          tradeable: boolean
        }
        Insert: {
          created_at?: string
          fetched_at?: string | null
          format: string
          id?: string
          liquidity: string
          market_id: string
          market_url?: string | null
          match_id: string
          observed_at: string
          scheduled_at: string
          source: string
          source_id?: string
          source_url?: string | null
          team1_ask?: number | null
          team1_bid?: number | null
          team1_id: string
          team2_ask?: number | null
          team2_bid?: number | null
          team2_id: string
          tradeable: boolean
        }
        Update: {
          created_at?: string
          fetched_at?: string | null
          format?: string
          id?: string
          liquidity?: string
          market_id?: string
          market_url?: string | null
          match_id?: string
          observed_at?: string
          scheduled_at?: string
          source?: string
          source_id?: string
          source_url?: string | null
          team1_ask?: number | null
          team1_bid?: number | null
          team1_id?: string
          team2_ask?: number | null
          team2_bid?: number | null
          team2_id?: string
          tradeable?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "market_kickoff_snapshots_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "market_kickoff_snapshots_team1_id_fkey"
            columns: ["team1_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "market_kickoff_snapshots_team2_id_fkey"
            columns: ["team2_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      match_anomaly_scores: {
        Row: {
          anomaly_types: string[]
          calculated_at: string
          created_at: string
          data_quality: number | null
          id: string
          match_id: string
          score: number
          trade_count: number
          wallet_count: number
        }
        Insert: {
          anomaly_types: string[]
          calculated_at?: string
          created_at?: string
          data_quality?: number | null
          id?: string
          match_id: string
          score: number
          trade_count?: number
          wallet_count?: number
        }
        Update: {
          anomaly_types?: string[]
          calculated_at?: string
          created_at?: string
          data_quality?: number | null
          id?: string
          match_id?: string
          score?: number
          trade_count?: number
          wallet_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "match_anomaly_scores_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: true
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      match_maps: {
        Row: {
          confirmed: boolean
          fetched_at: string | null
          id: string
          map_id: string | null
          match_id: string
          order_index: number
          source_id: string | null
          source_url: string | null
          team1_score: number | null
          team2_score: number | null
          veto_action: Database["public"]["Enums"]["veto_action"] | null
          veto_team_id: string | null
          winner_team_id: string | null
        }
        Insert: {
          confirmed?: boolean
          fetched_at?: string | null
          id?: string
          map_id?: string | null
          match_id: string
          order_index: number
          source_id?: string | null
          source_url?: string | null
          team1_score?: number | null
          team2_score?: number | null
          veto_action?: Database["public"]["Enums"]["veto_action"] | null
          veto_team_id?: string | null
          winner_team_id?: string | null
        }
        Update: {
          confirmed?: boolean
          fetched_at?: string | null
          id?: string
          map_id?: string | null
          match_id?: string
          order_index?: number
          source_id?: string | null
          source_url?: string | null
          team1_score?: number | null
          team2_score?: number | null
          veto_action?: Database["public"]["Enums"]["veto_action"] | null
          veto_team_id?: string | null
          winner_team_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "match_maps_map_id_fkey"
            columns: ["map_id"]
            isOneToOne: false
            referencedRelation: "maps"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "match_maps_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "match_maps_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "data_sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "match_maps_veto_team_id_fkey"
            columns: ["veto_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "match_maps_winner_team_id_fkey"
            columns: ["winner_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      match_market_links: {
        Row: {
          condition_id: string
          created_at: string
          id: string
          market_name: string
          match_id: string
          outcome_0_condition: string
          outcome_1_condition: string
        }
        Insert: {
          condition_id: string
          created_at?: string
          id?: string
          market_name: string
          match_id: string
          outcome_0_condition: string
          outcome_1_condition: string
        }
        Update: {
          condition_id?: string
          created_at?: string
          id?: string
          market_name?: string
          match_id?: string
          outcome_0_condition?: string
          outcome_1_condition?: string
        }
        Relationships: [
          {
            foreignKeyName: "match_market_links_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      matches: {
        Row: {
          created_at: string
          fetched_at: string | null
          format: Database["public"]["Enums"]["match_format"] | null
          id: string
          is_lan: boolean | null
          live_updated_at: string | null
          scheduled_at: string | null
          source_id: string | null
          source_url: string | null
          stage: string | null
          status: Database["public"]["Enums"]["match_status"]
          team1_id: string | null
          team1_score: number | null
          team2_id: string | null
          team2_score: number | null
          tournament_id: string | null
          updated_at: string
          winner_team_id: string | null
        }
        Insert: {
          created_at?: string
          fetched_at?: string | null
          format?: Database["public"]["Enums"]["match_format"] | null
          id?: string
          is_lan?: boolean | null
          live_updated_at?: string | null
          scheduled_at?: string | null
          source_id?: string | null
          source_url?: string | null
          stage?: string | null
          status?: Database["public"]["Enums"]["match_status"]
          team1_id?: string | null
          team1_score?: number | null
          team2_id?: string | null
          team2_score?: number | null
          tournament_id?: string | null
          updated_at?: string
          winner_team_id?: string | null
        }
        Update: {
          created_at?: string
          fetched_at?: string | null
          format?: Database["public"]["Enums"]["match_format"] | null
          id?: string
          is_lan?: boolean | null
          live_updated_at?: string | null
          scheduled_at?: string | null
          source_id?: string | null
          source_url?: string | null
          stage?: string | null
          status?: Database["public"]["Enums"]["match_status"]
          team1_id?: string | null
          team1_score?: number | null
          team2_id?: string | null
          team2_score?: number | null
          tournament_id?: string | null
          updated_at?: string
          winner_team_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "matches_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "data_sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matches_team1_id_fkey"
            columns: ["team1_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matches_team2_id_fkey"
            columns: ["team2_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matches_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matches_winner_team_id_fkey"
            columns: ["winner_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      member_titles: {
        Row: {
          granted_at: string
          granted_by: string | null
          title: string
          user_id: string
        }
        Insert: {
          granted_at?: string
          granted_by?: string | null
          title: string
          user_id: string
        }
        Update: {
          granted_at?: string
          granted_by?: string | null
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "member_titles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ml_model_versions: {
        Row: {
          artifact: Json | null
          code_sha: string
          created_at: string
          data_cutoff_at: string
          data_hash: string
          family: string
          feature_names: Json
          id: string
          metrics: Json
          params: Json
          report: Json
          status: string
          status_changed_at: string
          status_reason: string | null
          trained_at: string
          version: string
        }
        Insert: {
          artifact?: Json | null
          code_sha: string
          created_at?: string
          data_cutoff_at: string
          data_hash: string
          family: string
          feature_names?: Json
          id?: string
          metrics?: Json
          params?: Json
          report?: Json
          status?: string
          status_changed_at?: string
          status_reason?: string | null
          trained_at: string
          version: string
        }
        Update: {
          artifact?: Json | null
          code_sha?: string
          created_at?: string
          data_cutoff_at?: string
          data_hash?: string
          family?: string
          feature_names?: Json
          id?: string
          metrics?: Json
          params?: Json
          report?: Json
          status?: string
          status_changed_at?: string
          status_reason?: string | null
          trained_at?: string
          version?: string
        }
        Relationships: []
      }
      ml_runs: {
        Row: {
          code_sha: string | null
          details: Json
          error_message: string | null
          finished_at: string | null
          github_run_id: string | null
          id: string
          kind: string
          started_at: string
          status: string
        }
        Insert: {
          code_sha?: string | null
          details?: Json
          error_message?: string | null
          finished_at?: string | null
          github_run_id?: string | null
          id?: string
          kind: string
          started_at?: string
          status: string
        }
        Update: {
          code_sha?: string | null
          details?: Json
          error_message?: string | null
          finished_at?: string | null
          github_run_id?: string | null
          id?: string
          kind?: string
          started_at?: string
          status?: string
        }
        Relationships: []
      }
      model_versions: {
        Row: {
          created_at: string
          description: string | null
          id: string
          name: string
          params: Json
          status: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          id: string
          name: string
          params?: Json
          status?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          params?: Json
          status?: string
        }
        Relationships: []
      }
      notifications: {
        Row: {
          body: string
          created_at: string
          dedupe_key: string
          id: string
          kind: string
          link: string | null
          read_at: string | null
          title: string
          user_id: string
        }
        Insert: {
          body?: string
          created_at?: string
          dedupe_key: string
          id?: string
          kind: string
          link?: string | null
          read_at?: string | null
          title: string
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          dedupe_key?: string
          id?: string
          kind?: string
          link?: string | null
          read_at?: string | null
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      odds_comparisons: {
        Row: {
          bookmaker: string | null
          created_at: string
          id: string
          prediction_id: string
          team1_odds: number
          team2_odds: number
          user_id: string
        }
        Insert: {
          bookmaker?: string | null
          created_at?: string
          id?: string
          prediction_id: string
          team1_odds: number
          team2_odds: number
          user_id: string
        }
        Update: {
          bookmaker?: string | null
          created_at?: string
          id?: string
          prediction_id?: string
          team1_odds?: number
          team2_odds?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "odds_comparisons_prediction_id_fkey"
            columns: ["prediction_id"]
            isOneToOne: false
            referencedRelation: "predictions"
            referencedColumns: ["id"]
          },
        ]
      }
      oddspapi_fixture_links: {
        Row: {
          fetched_at: string
          fixture_ref: string
          match_id: string
          participant1_name: string
          participant2_name: string
          source_id: string
          source_url: string
          start_time: string
          swapped: boolean
          tournament_ref: number | null
          true_start_time: string | null
        }
        Insert: {
          fetched_at?: string
          fixture_ref: string
          match_id: string
          participant1_name: string
          participant2_name: string
          source_id?: string
          source_url: string
          start_time: string
          swapped: boolean
          tournament_ref?: number | null
          true_start_time?: string | null
        }
        Update: {
          fetched_at?: string
          fixture_ref?: string
          match_id?: string
          participant1_name?: string
          participant2_name?: string
          source_id?: string
          source_url?: string
          start_time?: string
          swapped?: boolean
          tournament_ref?: number | null
          true_start_time?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "oddspapi_fixture_links_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: true
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      oddspapi_price_points: {
        Row: {
          active: boolean
          bookmaker: string
          fetched_at: string
          fixture_ref: string
          id: number
          match_id: string
          observed_at: string
          scheduled_at: string
          source_id: string
          source_url: string
          swapped: boolean
          team1_price: number | null
          team2_price: number | null
        }
        Insert: {
          active: boolean
          bookmaker: string
          fetched_at?: string
          fixture_ref: string
          id?: number
          match_id: string
          observed_at: string
          scheduled_at: string
          source_id?: string
          source_url: string
          swapped: boolean
          team1_price?: number | null
          team2_price?: number | null
        }
        Update: {
          active?: boolean
          bookmaker?: string
          fetched_at?: string
          fixture_ref?: string
          id?: number
          match_id?: string
          observed_at?: string
          scheduled_at?: string
          source_id?: string
          source_url?: string
          swapped?: boolean
          team1_price?: number | null
          team2_price?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "oddspapi_price_points_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      oddspapi_requests: {
        Row: {
          fixture_ref: string | null
          http_status: number
          id: number
          items: number
          kind: string
          match_id: string | null
          requested_at: string
        }
        Insert: {
          fixture_ref?: string | null
          http_status: number
          id?: number
          items?: number
          kind: string
          match_id?: string | null
          requested_at?: string
        }
        Update: {
          fixture_ref?: string | null
          http_status?: number
          id?: number
          items?: number
          kind?: string
          match_id?: string | null
          requested_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "oddspapi_requests_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      operations_audit_log: {
        Row: {
          action: string
          at: string
          details: Json
          id: string
          user_id: string
        }
        Insert: {
          action: string
          at?: string
          details?: Json
          id?: string
          user_id: string
        }
        Update: {
          action?: string
          at?: string
          details?: Json
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      pandascore_roster_observations: {
        Row: {
          fetched_at: string | null
          id: string
          observed_at: string
          pandascore_team_id: string
          player_ids: string[]
          source_id: string
          source_url: string
          team_id: string
        }
        Insert: {
          fetched_at?: string | null
          id?: string
          observed_at?: string
          pandascore_team_id: string
          player_ids: string[]
          source_id?: string
          source_url: string
          team_id: string
        }
        Update: {
          fetched_at?: string | null
          id?: string
          observed_at?: string
          pandascore_team_id?: string
          player_ids?: string[]
          source_id?: string
          source_url?: string
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pandascore_roster_observations_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      player_statistics: {
        Row: {
          adr: number | null
          as_of: string
          fetched_at: string
          id: string
          impact: number | null
          kast: number | null
          map_id: string | null
          maps_played: number | null
          metrics: Json
          opening_deaths: number | null
          opening_kills: number | null
          period: Database["public"]["Enums"]["stat_period"]
          player_id: string
          rating: number | null
          source_id: string | null
          source_url: string | null
          team_id: string | null
        }
        Insert: {
          adr?: number | null
          as_of: string
          fetched_at?: string
          id?: string
          impact?: number | null
          kast?: number | null
          map_id?: string | null
          maps_played?: number | null
          metrics?: Json
          opening_deaths?: number | null
          opening_kills?: number | null
          period: Database["public"]["Enums"]["stat_period"]
          player_id: string
          rating?: number | null
          source_id?: string | null
          source_url?: string | null
          team_id?: string | null
        }
        Update: {
          adr?: number | null
          as_of?: string
          fetched_at?: string
          id?: string
          impact?: number | null
          kast?: number | null
          map_id?: string | null
          maps_played?: number | null
          metrics?: Json
          opening_deaths?: number | null
          opening_kills?: number | null
          period?: Database["public"]["Enums"]["stat_period"]
          player_id?: string
          rating?: number | null
          source_id?: string | null
          source_url?: string | null
          team_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "player_statistics_map_id_fkey"
            columns: ["map_id"]
            isOneToOne: false
            referencedRelation: "maps"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "player_statistics_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "player_statistics_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "data_sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "player_statistics_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      players: {
        Row: {
          country: string | null
          created_at: string
          fetched_at: string | null
          id: string
          nickname: string
          real_name: string | null
          slug: string
          source_id: string | null
          source_url: string | null
          updated_at: string
        }
        Insert: {
          country?: string | null
          created_at?: string
          fetched_at?: string | null
          id?: string
          nickname: string
          real_name?: string | null
          slug: string
          source_id?: string | null
          source_url?: string | null
          updated_at?: string
        }
        Update: {
          country?: string | null
          created_at?: string
          fetched_at?: string | null
          id?: string
          nickname?: string
          real_name?: string | null
          slug?: string
          source_id?: string | null
          source_url?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "players_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "data_sources"
            referencedColumns: ["id"]
          },
        ]
      }
      polymarket_odds_ticks: {
        Row: {
          fetched_at: string
          id: number
          liquidity: string | null
          market_id: string
          match_id: string
          observed_at: string
          scheduled_at: string
          source: string
          source_id: string
          source_url: string | null
          team1_ask: number | null
          team1_ask_size: number | null
          team1_bid: number | null
          team1_depth_1c: number | null
          team1_depth_2c: number | null
          team1_id: string
          team2_ask: number | null
          team2_ask_size: number | null
          team2_bid: number | null
          team2_depth_1c: number | null
          team2_depth_2c: number | null
          team2_id: string
          tradeable: boolean
        }
        Insert: {
          fetched_at?: string
          id?: number
          liquidity?: string | null
          market_id: string
          match_id: string
          observed_at: string
          scheduled_at: string
          source?: string
          source_id?: string
          source_url?: string | null
          team1_ask?: number | null
          team1_ask_size?: number | null
          team1_bid?: number | null
          team1_depth_1c?: number | null
          team1_depth_2c?: number | null
          team1_id: string
          team2_ask?: number | null
          team2_ask_size?: number | null
          team2_bid?: number | null
          team2_depth_1c?: number | null
          team2_depth_2c?: number | null
          team2_id: string
          tradeable?: boolean
        }
        Update: {
          fetched_at?: string
          id?: number
          liquidity?: string | null
          market_id?: string
          match_id?: string
          observed_at?: string
          scheduled_at?: string
          source?: string
          source_id?: string
          source_url?: string | null
          team1_ask?: number | null
          team1_ask_size?: number | null
          team1_bid?: number | null
          team1_depth_1c?: number | null
          team1_depth_2c?: number | null
          team1_id?: string
          team2_ask?: number | null
          team2_ask_size?: number | null
          team2_bid?: number | null
          team2_depth_1c?: number | null
          team2_depth_2c?: number | null
          team2_id?: string
          tradeable?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "polymarket_odds_ticks_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      predictions: {
        Row: {
          actual_winner_team_id: string | null
          brier: number | null
          confidence: number | null
          created_at: string
          data_quality: Json
          explanation: string | null
          factors: Json
          id: string
          inputs_snapshot: Json
          is_pre_match: boolean
          log_loss: number | null
          map_probabilities: Json
          match_id: string
          model_version_id: string
          resolved_at: string | null
          score_distribution: Json
          team1_win_prob: number
          team2_win_prob: number
        }
        Insert: {
          actual_winner_team_id?: string | null
          brier?: number | null
          confidence?: number | null
          created_at?: string
          data_quality?: Json
          explanation?: string | null
          factors?: Json
          id?: string
          inputs_snapshot?: Json
          is_pre_match?: boolean
          log_loss?: number | null
          map_probabilities?: Json
          match_id: string
          model_version_id: string
          resolved_at?: string | null
          score_distribution?: Json
          team1_win_prob: number
          team2_win_prob: number
        }
        Update: {
          actual_winner_team_id?: string | null
          brier?: number | null
          confidence?: number | null
          created_at?: string
          data_quality?: Json
          explanation?: string | null
          factors?: Json
          id?: string
          inputs_snapshot?: Json
          is_pre_match?: boolean
          log_loss?: number | null
          map_probabilities?: Json
          match_id?: string
          model_version_id?: string
          resolved_at?: string | null
          score_distribution?: Json
          team1_win_prob?: number
          team2_win_prob?: number
        }
        Relationships: [
          {
            foreignKeyName: "predictions_actual_winner_team_id_fkey"
            columns: ["actual_winner_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "predictions_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "predictions_model_version_id_fkey"
            columns: ["model_version_id"]
            isOneToOne: false
            referencedRelation: "model_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      pregame_analyses: {
        Row: {
          analysis_version: string
          computed_at: string
          coverage: Json
          coverage_pct: number
          evidence_level: number
          id: string
          kind: string
          match_id: string
          picked_team_id: string | null
          scheduled_at: string
          summary: string
        }
        Insert: {
          analysis_version: string
          computed_at?: string
          coverage?: Json
          coverage_pct: number
          evidence_level: number
          id?: string
          kind: string
          match_id: string
          picked_team_id?: string | null
          scheduled_at: string
          summary: string
        }
        Update: {
          analysis_version?: string
          computed_at?: string
          coverage?: Json
          coverage_pct?: number
          evidence_level?: number
          id?: string
          kind?: string
          match_id?: string
          picked_team_id?: string | null
          scheduled_at?: string
          summary?: string
        }
        Relationships: [
          {
            foreignKeyName: "pregame_analyses_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pregame_analyses_picked_team_id_fkey"
            columns: ["picked_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      pregame_insight_cache: {
        Row: {
          computed_at: string
          match_id: string
          payload: Json
        }
        Insert: {
          computed_at?: string
          match_id: string
          payload: Json
        }
        Update: {
          computed_at?: string
          match_id?: string
          payload?: Json
        }
        Relationships: [
          {
            foreignKeyName: "pregame_insight_cache_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: true
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      pregame_opinions: {
        Row: {
          analysis_version: string
          basis: string | null
          evidence: Json
          evidence_level: number
          id: string
          inputs: Json
          kind: string
          match_id: string
          outcome: string
          picked_team_id: string | null
          recorded_at: string
          reference_odds: number | null
          reference_odds_captured_at: string | null
          reference_odds_source: string | null
          scheduled_at: string
          settled_at: string | null
          summary: string
          team1_id: string
          team2_id: string
          void_detail: Json | null
          winner_team_id: string | null
        }
        Insert: {
          analysis_version: string
          basis?: string | null
          evidence?: Json
          evidence_level?: number
          id?: string
          inputs?: Json
          kind: string
          match_id: string
          outcome?: string
          picked_team_id?: string | null
          recorded_at?: string
          reference_odds?: number | null
          reference_odds_captured_at?: string | null
          reference_odds_source?: string | null
          scheduled_at: string
          settled_at?: string | null
          summary: string
          team1_id: string
          team2_id: string
          void_detail?: Json | null
          winner_team_id?: string | null
        }
        Update: {
          analysis_version?: string
          basis?: string | null
          evidence?: Json
          evidence_level?: number
          id?: string
          inputs?: Json
          kind?: string
          match_id?: string
          outcome?: string
          picked_team_id?: string | null
          recorded_at?: string
          reference_odds?: number | null
          reference_odds_captured_at?: string | null
          reference_odds_source?: string | null
          scheduled_at?: string
          settled_at?: string | null
          summary?: string
          team1_id?: string
          team2_id?: string
          void_detail?: Json | null
          winner_team_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pregame_opinions_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: true
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pregame_opinions_picked_team_id_fkey"
            columns: ["picked_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pregame_opinions_team1_id_fkey"
            columns: ["team1_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pregame_opinions_team2_id_fkey"
            columns: ["team2_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pregame_opinions_winner_team_id_fkey"
            columns: ["winner_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string | null
          id: string
          preferences: Json
          timezone: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          display_name?: string | null
          id: string
          preferences?: Json
          timezone?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_name?: string | null
          id?: string
          preferences?: Json
          timezone?: string
          updated_at?: string
        }
        Relationships: []
      }
      real_order_events: {
        Row: {
          at: string
          detail: Json
          id: string
          order_id: string
          status: string
        }
        Insert: {
          at?: string
          detail?: Json
          id?: string
          order_id: string
          status: string
        }
        Update: {
          at?: string
          detail?: Json
          id?: string
          order_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "real_order_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "real_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      real_orders: {
        Row: {
          amount_cents: number
          avg_price: number | null
          clob_order_id: string | null
          condition_id: string | null
          created_at: string
          detected_at: string | null
          executor: string
          filled_size: number | null
          geoblock: Json | null
          id: string
          idempotency_key: string
          limit_price: number
          market_slug: string | null
          outcome: string | null
          reason: string | null
          requested_by: string | null
          response: Json | null
          sent_at: string | null
          side: string
          source: string
          source_ref: string | null
          status: string
          token_id: string
          updated_at: string
        }
        Insert: {
          amount_cents: number
          avg_price?: number | null
          clob_order_id?: string | null
          condition_id?: string | null
          created_at?: string
          detected_at?: string | null
          executor?: string
          filled_size?: number | null
          geoblock?: Json | null
          id?: string
          idempotency_key: string
          limit_price: number
          market_slug?: string | null
          outcome?: string | null
          reason?: string | null
          requested_by?: string | null
          response?: Json | null
          sent_at?: string | null
          side: string
          source: string
          source_ref?: string | null
          status: string
          token_id: string
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          avg_price?: number | null
          clob_order_id?: string | null
          condition_id?: string | null
          created_at?: string
          detected_at?: string | null
          executor?: string
          filled_size?: number | null
          geoblock?: Json | null
          id?: string
          idempotency_key?: string
          limit_price?: number
          market_slug?: string | null
          outcome?: string | null
          reason?: string | null
          requested_by?: string | null
          response?: Json | null
          sent_at?: string | null
          side?: string
          source?: string
          source_ref?: string | null
          status?: string
          token_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      rosters: {
        Row: {
          confirmed: boolean
          created_at: string
          fetched_at: string | null
          id: string
          is_standin: boolean
          joined_at: string | null
          left_at: string | null
          player_id: string
          role: string | null
          source_id: string | null
          source_url: string | null
          team_id: string
        }
        Insert: {
          confirmed?: boolean
          created_at?: string
          fetched_at?: string | null
          id?: string
          is_standin?: boolean
          joined_at?: string | null
          left_at?: string | null
          player_id: string
          role?: string | null
          source_id?: string | null
          source_url?: string | null
          team_id: string
        }
        Update: {
          confirmed?: boolean
          created_at?: string
          fetched_at?: string | null
          id?: string
          is_standin?: boolean
          joined_at?: string | null
          left_at?: string | null
          player_id?: string
          role?: string | null
          source_id?: string | null
          source_url?: string | null
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rosters_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rosters_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "data_sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rosters_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      shadow_forecasts: {
        Row: {
          chosen_team_id: string | null
          coverage: Json
          created_at: string
          data_cutoff_at: string
          feature_hash: string
          format: string
          id: string
          inputs: Json
          match_id: string
          model_role: string
          model_version: string
          outcome: string
          scheduled_at: string
          settle_reason: string | null
          settled_at: string | null
          team1_id: string
          team1_prob: number
          team1_won: boolean | null
          team2_id: string
          winner_team_id: string | null
        }
        Insert: {
          chosen_team_id?: string | null
          coverage?: Json
          created_at?: string
          data_cutoff_at: string
          feature_hash: string
          format: string
          id?: string
          inputs?: Json
          match_id: string
          model_role: string
          model_version: string
          outcome?: string
          scheduled_at: string
          settle_reason?: string | null
          settled_at?: string | null
          team1_id: string
          team1_prob: number
          team1_won?: boolean | null
          team2_id: string
          winner_team_id?: string | null
        }
        Update: {
          chosen_team_id?: string | null
          coverage?: Json
          created_at?: string
          data_cutoff_at?: string
          feature_hash?: string
          format?: string
          id?: string
          inputs?: Json
          match_id?: string
          model_role?: string
          model_version?: string
          outcome?: string
          scheduled_at?: string
          settle_reason?: string | null
          settled_at?: string | null
          team1_id?: string
          team1_prob?: number
          team1_won?: boolean | null
          team2_id?: string
          winner_team_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shadow_forecasts_chosen_team_id_fkey"
            columns: ["chosen_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shadow_forecasts_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shadow_forecasts_team1_id_fkey"
            columns: ["team1_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shadow_forecasts_team2_id_fkey"
            columns: ["team2_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shadow_forecasts_winner_team_id_fkey"
            columns: ["winner_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      shared_cache: {
        Row: {
          computed_at: string
          key: string
          payload: Json
        }
        Insert: {
          computed_at?: string
          key: string
          payload: Json
        }
        Update: {
          computed_at?: string
          key?: string
          payload?: Json
        }
        Relationships: []
      }
      suspicious_wallets: {
        Row: {
          address: string
          created_at: string
          marked_by: string | null
          note: string
        }
        Insert: {
          address: string
          created_at?: string
          marked_by?: string | null
          note?: string
        }
        Update: {
          address?: string
          created_at?: string
          marked_by?: string | null
          note?: string
        }
        Relationships: []
      }
      team_aliases: {
        Row: {
          alias: string
          created_at: string
          evidence: string | null
          id: string
          method: string
          source: string
          team_id: string
        }
        Insert: {
          alias: string
          created_at?: string
          evidence?: string | null
          id?: string
          method: string
          source: string
          team_id: string
        }
        Update: {
          alias?: string
          created_at?: string
          evidence?: string | null
          id?: string
          method?: string
          source?: string
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "team_aliases_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      team_statistics: {
        Row: {
          as_of: string
          fetched_at: string
          id: string
          losses: number | null
          map_id: string | null
          maps_played: number | null
          matches_played: number | null
          metrics: Json
          period: Database["public"]["Enums"]["stat_period"]
          rounds_lost: number | null
          rounds_won: number | null
          source_id: string | null
          source_url: string | null
          team_id: string
          wins: number | null
        }
        Insert: {
          as_of: string
          fetched_at?: string
          id?: string
          losses?: number | null
          map_id?: string | null
          maps_played?: number | null
          matches_played?: number | null
          metrics?: Json
          period: Database["public"]["Enums"]["stat_period"]
          rounds_lost?: number | null
          rounds_won?: number | null
          source_id?: string | null
          source_url?: string | null
          team_id: string
          wins?: number | null
        }
        Update: {
          as_of?: string
          fetched_at?: string
          id?: string
          losses?: number | null
          map_id?: string | null
          maps_played?: number | null
          matches_played?: number | null
          metrics?: Json
          period?: Database["public"]["Enums"]["stat_period"]
          rounds_lost?: number | null
          rounds_won?: number | null
          source_id?: string | null
          source_url?: string | null
          team_id?: string
          wins?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "team_statistics_map_id_fkey"
            columns: ["map_id"]
            isOneToOne: false
            referencedRelation: "maps"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "team_statistics_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "data_sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "team_statistics_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      teams: {
        Row: {
          country: string | null
          created_at: string
          fetched_at: string | null
          id: string
          logo_url: string | null
          name: string
          short_name: string | null
          slug: string
          source_id: string | null
          source_url: string | null
          updated_at: string
        }
        Insert: {
          country?: string | null
          created_at?: string
          fetched_at?: string | null
          id?: string
          logo_url?: string | null
          name: string
          short_name?: string | null
          slug: string
          source_id?: string | null
          source_url?: string | null
          updated_at?: string
        }
        Update: {
          country?: string | null
          created_at?: string
          fetched_at?: string | null
          id?: string
          logo_url?: string | null
          name?: string
          short_name?: string | null
          slug?: string
          source_id?: string | null
          source_url?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "teams_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "data_sources"
            referencedColumns: ["id"]
          },
        ]
      }
      terminal_initial_signals: {
        Row: {
          book_price: number
          condition_id: string
          fetched_at: string
          format: string
          market_id: string
          market_start_at: string
          match_id: string
          observed_at: string
          opening_team1_mid: number
          opening_team2_mid: number
          opening_tick_id: number
          outcome: string
          quote_team1_mid: number
          quote_team2_mid: number
          quote_tick_id: number
          recorded_at: string
          rule_version: string
          scheduled_at: string
          score: number
          selected_team_id: string
          source_id: string
          source_url: string
          team1_id: string
          team2_id: string
        }
        Insert: {
          book_price: number
          condition_id: string
          fetched_at: string
          format: string
          market_id: string
          market_start_at: string
          match_id: string
          observed_at: string
          opening_team1_mid: number
          opening_team2_mid: number
          opening_tick_id: number
          outcome: string
          quote_team1_mid: number
          quote_team2_mid: number
          quote_tick_id: number
          recorded_at?: string
          rule_version?: string
          scheduled_at: string
          score: number
          selected_team_id: string
          source_id?: string
          source_url: string
          team1_id: string
          team2_id: string
        }
        Update: {
          book_price?: number
          condition_id?: string
          fetched_at?: string
          format?: string
          market_id?: string
          market_start_at?: string
          match_id?: string
          observed_at?: string
          opening_team1_mid?: number
          opening_team2_mid?: number
          opening_tick_id?: number
          outcome?: string
          quote_team1_mid?: number
          quote_team2_mid?: number
          quote_tick_id?: number
          recorded_at?: string
          rule_version?: string
          scheduled_at?: string
          score?: number
          selected_team_id?: string
          source_id?: string
          source_url?: string
          team1_id?: string
          team2_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "terminal_initial_signals_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "terminal_initial_signals_opening_tick_id_fkey"
            columns: ["opening_tick_id"]
            isOneToOne: false
            referencedRelation: "polymarket_odds_ticks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "terminal_initial_signals_quote_tick_id_fkey"
            columns: ["quote_tick_id"]
            isOneToOne: false
            referencedRelation: "polymarket_odds_ticks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "terminal_initial_signals_selected_team_id_fkey"
            columns: ["selected_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "terminal_initial_signals_team1_id_fkey"
            columns: ["team1_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "terminal_initial_signals_team2_id_fkey"
            columns: ["team2_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      tournaments: {
        Row: {
          created_at: string
          end_at: string | null
          fetched_at: string | null
          id: string
          is_lan: boolean | null
          location: string | null
          name: string
          slug: string
          source_id: string | null
          source_url: string | null
          start_at: string | null
          tier: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          end_at?: string | null
          fetched_at?: string | null
          id?: string
          is_lan?: boolean | null
          location?: string | null
          name: string
          slug: string
          source_id?: string | null
          source_url?: string | null
          start_at?: string | null
          tier?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          end_at?: string | null
          fetched_at?: string | null
          id?: string
          is_lan?: boolean | null
          location?: string | null
          name?: string
          slug?: string
          source_id?: string | null
          source_url?: string | null
          start_at?: string | null
          tier?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tournaments_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "data_sources"
            referencedColumns: ["id"]
          },
        ]
      }
      trade_anomalies: {
        Row: {
          anomaly_type: string
          condition_id: string
          created_at: string
          details: Json
          detected_at: string
          id: string
          match_id: string | null
          resolved: boolean
          resolved_at: string | null
          score: number
          wallet_id: string | null
        }
        Insert: {
          anomaly_type: string
          condition_id: string
          created_at?: string
          details: Json
          detected_at?: string
          id?: string
          match_id?: string | null
          resolved?: boolean
          resolved_at?: string | null
          score: number
          wallet_id?: string | null
        }
        Update: {
          anomaly_type?: string
          condition_id?: string
          created_at?: string
          details?: Json
          detected_at?: string
          id?: string
          match_id?: string | null
          resolved?: boolean
          resolved_at?: string | null
          score?: number
          wallet_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "trade_anomalies_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trade_anomalies_wallet_id_fkey"
            columns: ["wallet_id"]
            isOneToOne: false
            referencedRelation: "wallet_addresses"
            referencedColumns: ["id"]
          },
        ]
      }
      trading_settings: {
        Row: {
          copy_markets: string[]
          copy_min_source_usd: number
          executor: string
          id: boolean
          max_day_cents: number
          max_order_cents: number
          max_price: number
          max_price_drift: number
          max_signal_age_s: number
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          copy_markets?: string[]
          copy_min_source_usd?: number
          executor?: string
          id?: boolean
          max_day_cents?: number
          max_order_cents?: number
          max_price?: number
          max_price_drift?: number
          max_signal_age_s?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          copy_markets?: string[]
          copy_min_source_usd?: number
          executor?: string
          id?: boolean
          max_day_cents?: number
          max_order_cents?: number
          max_price?: number
          max_price_drift?: number
          max_signal_age_s?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      user_copy_settings: {
        Row: {
          enabled: boolean
          follows: string[]
          max_day_cents: number
          max_drift: number
          max_order_cents: number
          max_price: number
          max_signal_age_s: number
          min_source_usd: number
          updated_at: string
          user_id: string
        }
        Insert: {
          enabled?: boolean
          follows?: string[]
          max_day_cents?: number
          max_drift?: number
          max_order_cents?: number
          max_price?: number
          max_signal_age_s?: number
          min_source_usd?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          enabled?: boolean
          follows?: string[]
          max_day_cents?: number
          max_drift?: number
          max_order_cents?: number
          max_price?: number
          max_signal_age_s?: number
          min_source_usd?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_presence: {
        Row: {
          last_seen_at: string
          user_id: string
        }
        Insert: {
          last_seen_at?: string
          user_id: string
        }
        Update: {
          last_seen_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_presence_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_real_orders: {
        Row: {
          amount_cents: number
          clob_order_id: string | null
          condition_id: string | null
          created_at: string
          geoblock: Json | null
          id: string
          idempotency_key: string
          limit_price: number
          outcome: string | null
          reason: string | null
          response: Json | null
          side: string
          source: string
          source_ref: string | null
          status: string
          token_id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          amount_cents: number
          clob_order_id?: string | null
          condition_id?: string | null
          created_at?: string
          geoblock?: Json | null
          id?: string
          idempotency_key: string
          limit_price: number
          outcome?: string | null
          reason?: string | null
          response?: Json | null
          side: string
          source: string
          source_ref?: string | null
          status: string
          token_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          amount_cents?: number
          clob_order_id?: string | null
          condition_id?: string | null
          created_at?: string
          geoblock?: Json | null
          id?: string
          idempotency_key?: string
          limit_price?: number
          outcome?: string | null
          reason?: string | null
          response?: Json | null
          side?: string
          source?: string
          source_ref?: string | null
          status?: string
          token_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      user_wallet_vaults: {
        Row: {
          ciphertext: string
          created_at: string
          funder_address: string
          iterations: number
          iv: string
          salt: string
          signature_type: number
          signer_address: string
          updated_at: string
          user_id: string
        }
        Insert: {
          ciphertext: string
          created_at?: string
          funder_address: string
          iterations: number
          iv: string
          salt: string
          signature_type?: number
          signer_address: string
          updated_at?: string
          user_id: string
        }
        Update: {
          ciphertext?: string
          created_at?: string
          funder_address?: string
          iterations?: number
          iv?: string
          salt?: string
          signature_type?: number
          signer_address?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      value_bets_paper: {
        Row: {
          basis: string
          closing_fair: number | null
          closing_observed_at: string | null
          clv: number | null
          edge: number
          entry_ask: number
          entry_ask_size: number | null
          entry_bid: number
          entry_observed_at: string
          entry_opp_ask: number | null
          entry_opp_bid: number | null
          entry_policy: string
          entry_source: string
          flag: string | null
          id: string
          kelly_stake: number
          line_move: number | null
          line_ref_at: string | null
          line_ref_mid: number | null
          market_fair: number | null
          market_id: string
          match_id: string
          model_p: number
          opinion_id: string
          outcome: string | null
          picked_team_id: string
          recorded_at: string
          settled_at: string | null
          unit_pnl: number | null
          would_bet: boolean
        }
        Insert: {
          basis: string
          closing_fair?: number | null
          closing_observed_at?: string | null
          clv?: number | null
          edge: number
          entry_ask: number
          entry_ask_size?: number | null
          entry_bid: number
          entry_observed_at: string
          entry_opp_ask?: number | null
          entry_opp_bid?: number | null
          entry_policy?: string
          entry_source: string
          flag?: string | null
          id?: string
          kelly_stake: number
          line_move?: number | null
          line_ref_at?: string | null
          line_ref_mid?: number | null
          market_fair?: number | null
          market_id: string
          match_id: string
          model_p: number
          opinion_id: string
          outcome?: string | null
          picked_team_id: string
          recorded_at?: string
          settled_at?: string | null
          unit_pnl?: number | null
          would_bet: boolean
        }
        Update: {
          basis?: string
          closing_fair?: number | null
          closing_observed_at?: string | null
          clv?: number | null
          edge?: number
          entry_ask?: number
          entry_ask_size?: number | null
          entry_bid?: number
          entry_observed_at?: string
          entry_opp_ask?: number | null
          entry_opp_bid?: number | null
          entry_policy?: string
          entry_source?: string
          flag?: string | null
          id?: string
          kelly_stake?: number
          line_move?: number | null
          line_ref_at?: string | null
          line_ref_mid?: number | null
          market_fair?: number | null
          market_id?: string
          match_id?: string
          model_p?: number
          opinion_id?: string
          outcome?: string | null
          picked_team_id?: string
          recorded_at?: string
          settled_at?: string | null
          unit_pnl?: number | null
          would_bet?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "value_bets_paper_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "value_bets_paper_opinion_id_fkey"
            columns: ["opinion_id"]
            isOneToOne: false
            referencedRelation: "pregame_opinions"
            referencedColumns: ["id"]
          },
        ]
      }
      valve_ranking_entries: {
        Row: {
          fetched_at: string
          points: number
          position: number
          published_on: string
          roster: string[]
          source_id: string
          source_url: string
          team_key: string
          team_name: string
        }
        Insert: {
          fetched_at?: string
          points: number
          position: number
          published_on: string
          roster?: string[]
          source_id?: string
          source_url: string
          team_key: string
          team_name: string
        }
        Update: {
          fetched_at?: string
          points?: number
          position?: number
          published_on?: string
          roster?: string[]
          source_id?: string
          source_url?: string
          team_key?: string
          team_name?: string
        }
        Relationships: []
      }
      wallet_activity_timeline: {
        Row: {
          activity_type: string
          condition_id: string | null
          created_at: string
          description: string | null
          evidence: Json | null
          id: string
          match_id: string | null
          outcome: string | null
          trade_id: string | null
          value: number | null
          value_usd: number | null
          wallet_id: string | null
        }
        Insert: {
          activity_type: string
          condition_id?: string | null
          created_at?: string
          description?: string | null
          evidence?: Json | null
          id?: string
          match_id?: string | null
          outcome?: string | null
          trade_id?: string | null
          value?: number | null
          value_usd?: number | null
          wallet_id?: string | null
        }
        Update: {
          activity_type?: string
          condition_id?: string | null
          created_at?: string
          description?: string | null
          evidence?: Json | null
          id?: string
          match_id?: string | null
          outcome?: string | null
          trade_id?: string | null
          value?: number | null
          value_usd?: number | null
          wallet_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "wallet_activity_timeline_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_activity_timeline_trade_id_fkey"
            columns: ["trade_id"]
            isOneToOne: false
            referencedRelation: "wallet_trades"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_activity_timeline_wallet_id_fkey"
            columns: ["wallet_id"]
            isOneToOne: false
            referencedRelation: "wallet_addresses"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_addresses: {
        Row: {
          address: string
          alias: string | null
          created_at: string
          first_observed_at: string
          id: string
          is_watched: boolean
          last_activity_at: string
          metadata: Json
          source: string
          updated_at: string
        }
        Insert: {
          address: string
          alias?: string | null
          created_at?: string
          first_observed_at?: string
          id?: string
          is_watched?: boolean
          last_activity_at?: string
          metadata?: Json
          source: string
          updated_at?: string
        }
        Update: {
          address?: string
          alias?: string | null
          created_at?: string
          first_observed_at?: string
          id?: string
          is_watched?: boolean
          last_activity_at?: string
          metadata?: Json
          source?: string
          updated_at?: string
        }
        Relationships: []
      }
      wallet_analytics: {
        Row: {
          avg_return: number | null
          calculated_for_market: string | null
          created_at: string
          id: string
          last_calculated_at: string
          max_drawdown: number | null
          realized_pnl: number | null
          sharpe_ratio: number | null
          total_buy_volume: number | null
          total_buys: number
          total_sell_volume: number | null
          total_sells: number
          total_trades: number
          unrealized_pnl: number | null
          updated_at: string
          wallet_id: string | null
          win_rate: number | null
        }
        Insert: {
          avg_return?: number | null
          calculated_for_market?: string | null
          created_at?: string
          id?: string
          last_calculated_at?: string
          max_drawdown?: number | null
          realized_pnl?: number | null
          sharpe_ratio?: number | null
          total_buy_volume?: number | null
          total_buys?: number
          total_sell_volume?: number | null
          total_sells?: number
          total_trades?: number
          unrealized_pnl?: number | null
          updated_at?: string
          wallet_id?: string | null
          win_rate?: number | null
        }
        Update: {
          avg_return?: number | null
          calculated_for_market?: string | null
          created_at?: string
          id?: string
          last_calculated_at?: string
          max_drawdown?: number | null
          realized_pnl?: number | null
          sharpe_ratio?: number | null
          total_buy_volume?: number | null
          total_buys?: number
          total_sell_volume?: number | null
          total_sells?: number
          total_trades?: number
          unrealized_pnl?: number | null
          updated_at?: string
          wallet_id?: string | null
          win_rate?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "wallet_analytics_wallet_id_fkey"
            columns: ["wallet_id"]
            isOneToOne: false
            referencedRelation: "wallet_addresses"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_incremental_checkpoints: {
        Row: {
          checkpoint: Json | null
          lease_id: string | null
          lease_until: string
          revision: number
          scope_id: string
        }
        Insert: {
          checkpoint?: Json | null
          lease_id?: string | null
          lease_until?: string
          revision?: number
          scope_id: string
        }
        Update: {
          checkpoint?: Json | null
          lease_id?: string | null
          lease_until?: string
          revision?: number
          scope_id?: string
        }
        Relationships: []
      }
      wallet_match_events: {
        Row: {
          detected_at: string
          event_at: string
          event_key: string
          id: string
          kind: string
          market: string | null
          match_id: string
          reasons: string[]
          side: string
          team: string | null
          usd: number
          wallet: string
        }
        Insert: {
          detected_at?: string
          event_at: string
          event_key: string
          id?: string
          kind: string
          market?: string | null
          match_id: string
          reasons?: string[]
          side: string
          team?: string | null
          usd: number
          wallet: string
        }
        Update: {
          detected_at?: string
          event_at?: string
          event_key?: string
          id?: string
          kind?: string
          market?: string | null
          match_id?: string
          reasons?: string[]
          side?: string
          team?: string | null
          usd?: number
          wallet?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallet_match_events_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_positions: {
        Row: {
          avg_price: number | null
          condition_id: string
          created_at: string
          entry_price: number | null
          entry_size: number | null
          first_trade_at: string
          id: string
          last_update_at: string
          outcome: string
          outcome_index: number
          position_status: string
          realized_pnl: number | null
          size: number
          token_id: string
          unrealized_pnl: number | null
          wallet_id: string | null
        }
        Insert: {
          avg_price?: number | null
          condition_id: string
          created_at?: string
          entry_price?: number | null
          entry_size?: number | null
          first_trade_at: string
          id?: string
          last_update_at?: string
          outcome: string
          outcome_index: number
          position_status: string
          realized_pnl?: number | null
          size?: number
          token_id: string
          unrealized_pnl?: number | null
          wallet_id?: string | null
        }
        Update: {
          avg_price?: number | null
          condition_id?: string
          created_at?: string
          entry_price?: number | null
          entry_size?: number | null
          first_trade_at?: string
          id?: string
          last_update_at?: string
          outcome?: string
          outcome_index?: number
          position_status?: string
          realized_pnl?: number | null
          size?: number
          token_id?: string
          unrealized_pnl?: number | null
          wallet_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "wallet_positions_wallet_id_fkey"
            columns: ["wallet_id"]
            isOneToOne: false
            referencedRelation: "wallet_addresses"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_sync_runs: {
        Row: {
          created_at: string
          duration_ms: number | null
          error_count: number
          id: string
          metadata: Json
          run_completed_at: string | null
          run_started_at: string
          trades_inserted: number
          trades_skipped: number
          wallets_processed: number
        }
        Insert: {
          created_at?: string
          duration_ms?: number | null
          error_count?: number
          id?: string
          metadata?: Json
          run_completed_at?: string | null
          run_started_at: string
          trades_inserted?: number
          trades_skipped?: number
          wallets_processed?: number
        }
        Update: {
          created_at?: string
          duration_ms?: number | null
          error_count?: number
          id?: string
          metadata?: Json
          run_completed_at?: string | null
          run_started_at?: string
          trades_inserted?: number
          trades_skipped?: number
          wallets_processed?: number
        }
        Relationships: []
      }
      wallet_trades: {
        Row: {
          block_number: number | null
          condition_id: string
          created_at: string
          fee: string | null
          id: string
          log_index: number | null
          metadata: Json
          observed_latency_ms: number | null
          outcome: string
          outcome_index: number
          price: number
          received_at: string
          side: string
          size: number
          timestamp: string
          token_id: string | null
          transaction_hash: string
          value_usd: number | null
          wallet_id: string | null
        }
        Insert: {
          block_number?: number | null
          condition_id: string
          created_at?: string
          fee?: string | null
          id?: string
          log_index?: number | null
          metadata?: Json
          observed_latency_ms?: number | null
          outcome: string
          outcome_index: number
          price: number
          received_at?: string
          side: string
          size: number
          timestamp: string
          token_id?: string | null
          transaction_hash: string
          value_usd?: number | null
          wallet_id?: string | null
        }
        Update: {
          block_number?: number | null
          condition_id?: string
          created_at?: string
          fee?: string | null
          id?: string
          log_index?: number | null
          metadata?: Json
          observed_latency_ms?: number | null
          outcome?: string
          outcome_index?: number
          price?: number
          received_at?: string
          side?: string
          size?: number
          timestamp?: string
          token_id?: string | null
          transaction_hash?: string
          value_usd?: number | null
          wallet_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "wallet_trades_wallet_id_fkey"
            columns: ["wallet_id"]
            isOneToOne: false
            referencedRelation: "wallet_addresses"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      acquire_liquipedia_request: { Args: { p_token: string }; Returns: Json }
      admin_grant_coins: {
        Args: { _amount: number; _note?: string; _to: string }
        Returns: Json
      }
      arena_coin_balance: { Args: { _uid: string }; Returns: number }
      bind_liquipedia_team: {
        Args: {
          p_page_id: string
          p_review: Json
          p_team_id: string
          p_triggered_by: string
        }
        Returns: Json
      }
      bot_winrate_metrics: {
        Args: { p_since?: string }
        Returns: {
          average_odds: number
          average_stake: number
          losses: number
          max_drawdown_units: number
          mode: string
          net_units: number
          pending_picks: number
          staked_units: number
          total_picks: number
          voids: number
          wins: number
        }[]
      }
      claim_daily_coins: { Args: never; Returns: Json }
      finish_liquipedia_roster_job: {
        Args: {
          p_details: Json
          p_error: string
          p_status: string
          p_token: string
        }
        Returns: Json
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      link_faceit_auto: {
        Args: {
          p_canonical_name: string
          p_evidence: string
          p_faceit_id: string
          p_faceit_name: string
          p_player_id: string
          p_source_url: string
        }
        Returns: boolean
      }
      link_faceit_by_official_steam: {
        Args: {
          p_faceit_country: string
          p_faceit_id: string
          p_faceit_nickname: string
          p_faceit_steam: string
          p_faceit_url: string
          p_panda_country: string
          p_panda_external_id: string
          p_panda_nickname: string
          p_panda_steam: string
          p_player_id: string
        }
        Returns: boolean
      }
      link_verified_faceit_identity: {
        Args: {
          p_canonical_name: string
          p_entity_id: string
          p_faceit_id: string
          p_faceit_name: string
          p_kind: string
          p_source_url: string
          p_verified_by: string
        }
        Returns: boolean
      }
      ops_table_usage: {
        Args: never
        Returns: {
          est_rows: number
          table_name: string
          total_bytes: number
        }[]
      }
      release_liquipedia_request: {
        Args: { p_backoff_seconds?: number; p_token: string }
        Returns: Json
      }
      start_liquipedia_roster_job: {
        Args: { p_triggered_by?: string }
        Returns: Json
      }
      store_liquipedia_roster_snapshot: {
        Args: { p_job_token: string; p_snapshot: Json; p_team_id: string }
        Returns: Json
      }
      value_bet_paper_expected_flag: {
        Args: {
          fair: number
          move: number
          p: number
          policy: string
          slack: number
          spread: number
        }
        Returns: string
      }
      wallet_append_incremental_page: {
        Args: { p_lease: string; p_rows: Json; p_scope: string }
        Returns: {
          created_at: string
          fill_key: string
          inserted: boolean
          received_at: string
          trade_id: string
          wallet_id: string
        }[]
      }
      wallet_incremental_preflight: { Args: never; Returns: Json }
    }
    Enums: {
      app_role: "admin" | "user" | "moderator" | "owner"
      match_format: "BO1" | "BO3" | "BO5"
      match_status: "upcoming" | "live" | "finished" | "cancelled" | "postponed"
      source_status:
        | "connected"
        | "pending_config"
        | "blocked"
        | "error"
        | "disabled"
      stat_period: "last5" | "last10" | "d30" | "d90" | "all"
      sync_status: "running" | "success" | "partial" | "error" | "skipped"
      veto_action: "pick" | "ban" | "decider"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "user", "moderator", "owner"],
      match_format: ["BO1", "BO3", "BO5"],
      match_status: ["upcoming", "live", "finished", "cancelled", "postponed"],
      source_status: [
        "connected",
        "pending_config",
        "blocked",
        "error",
        "disabled",
      ],
      stat_period: ["last5", "last10", "d30", "d90", "all"],
      sync_status: ["running", "success", "partial", "error", "skipped"],
      veto_action: ["pick", "ban", "decider"],
    },
  },
} as const
