-- Performance review 2026-11-09 (implementation round). Indexes only: no data,
-- grants, policies or results change.
--
-- 1) The dossier's LAN coverage count (pregame-insights.server.ts, `lanRows`:
--    matches WHERE is_lan IS NOT NULL, count exact) was a sequential scan of all
--    ~33k fixtures (pg_stat_statements: 2.868 calls, 135 ms mean). A partial
--    index on id holds only the rows that have the flag (0 today), so the global
--    count reads an empty index, and a per-fixture variant (`id IN (...) AND
--    is_lan IS NOT NULL`) also uses it.
CREATE INDEX IF NOT EXISTS matches_is_lan_known ON public.matches (id) WHERE is_lan IS NOT NULL;

-- 2) The reconciler status read (pregame-opinions.functions.ts, reconcileStatus:
--    job_type LIKE 'scheduled%' OR job_type = 'manual_settlement' ORDER BY
--    started_at DESC LIMIT 12) cannot use (job_type, started_at DESC) because of
--    the OR/LIKE, so it scanned and sorted the whole log (EXPLAIN: 953 ms). With
--    started_at DESC it walks the newest rows and stops after 12 matches.
CREATE INDEX IF NOT EXISTS data_sync_logs_started ON public.data_sync_logs (started_at DESC);
