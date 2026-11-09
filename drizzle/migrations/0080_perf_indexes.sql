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

-- 2) The started_at DESC index on data_sync_logs for the reconciler status read
--    already exists as data_sync_logs_started_desc (migration 0021, created from
--    Lovable on 2026-11-09); not duplicated here.
