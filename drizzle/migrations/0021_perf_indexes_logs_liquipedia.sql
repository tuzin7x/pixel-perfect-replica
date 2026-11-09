-- Performance review 2026-11-09 (round 4, database optimization).
-- data_sync_logs: "job_type LIKE 'scheduled%' OR job_type = 'manual_settlement'
-- ORDER BY started_at DESC LIMIT 12" (reconciler status) sorted the whole table
-- (~390 ms x 690 calls). A started_at index lets it stop after 12 matching rows.
CREATE INDEX IF NOT EXISTS data_sync_logs_started_desc ON public.data_sync_logs (started_at DESC);
-- liquipedia_map_results: windowed reads on played_at (map stats, ML dataset,
-- map models, team identity; ~12k calls) and "ORDER BY fetched_at DESC LIMIT 3000"
-- (alias resolution, health) had no usable index.
CREATE INDEX IF NOT EXISTS lp_map_results_played_at ON public.liquipedia_map_results (played_at);
CREATE INDEX IF NOT EXISTS lp_map_results_fetched_at ON public.liquipedia_map_results (fetched_at DESC);