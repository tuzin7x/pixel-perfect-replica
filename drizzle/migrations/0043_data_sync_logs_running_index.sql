-- Performance review 2026-11-09: the lease/guard query on data_sync_logs
-- (status = 'running' ordered by started_at) was the most expensive statement
-- in pg_stat_statements (12k calls, ~92 ms each). Partial index on running rows.
CREATE INDEX IF NOT EXISTS data_sync_logs_running_job ON public.data_sync_logs (job_type, started_at) WHERE status = 'running';
