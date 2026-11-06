-- Performance indexes for the hottest read paths (Painel, settlement, history,
-- team form/H2H lookups, ledger by kickoff). Additive only.
CREATE INDEX IF NOT EXISTS matches_status_scheduled_idx ON public.matches (status, scheduled_at);
CREATE INDEX IF NOT EXISTS matches_team1_scheduled_idx ON public.matches (team1_id, scheduled_at DESC);
CREATE INDEX IF NOT EXISTS matches_team2_scheduled_idx ON public.matches (team2_id, scheduled_at DESC);
CREATE INDEX IF NOT EXISTS matches_tournament_idx ON public.matches (tournament_id);
CREATE INDEX IF NOT EXISTS pregame_opinions_scheduled_idx ON public.pregame_opinions (scheduled_at DESC);
CREATE INDEX IF NOT EXISTS pregame_opinions_pending_idx ON public.pregame_opinions (scheduled_at) WHERE outcome IS NULL OR outcome = 'pending';
CREATE INDEX IF NOT EXISTS shadow_forecasts_version_scheduled_idx ON public.shadow_forecasts (model_version, scheduled_at DESC);
