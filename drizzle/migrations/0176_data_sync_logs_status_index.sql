-- Performance (Desempenho 7x, 2026-11-12): the job-lock reads ask PostgREST for
-- `data_sync_logs WHERE status = $1 ORDER BY started_at` (17 028 calls in pg_stat_statements, mean 66.7 ms).
-- PostgREST sends `status` as a parameter, so the generic plan cannot use the partial
-- `WHERE status = 'running'` indexes and walks the whole table backwards (measured with a forced
-- generic plan: 9.2 ms, 11 262 rows read and dropped, 0 returned). A plain (status, started_at)
-- index serves the parameterised form. Small table; no data change.
CREATE INDEX IF NOT EXISTS data_sync_logs_status_started ON public.data_sync_logs (status, started_at);

NOTIFY pgrst, 'reload schema';
