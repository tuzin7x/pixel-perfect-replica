-- DB incident 2026-11-09 (Tiny -> Small instance). No data, grant, policy or
-- result changes.
--
-- 1) Already created directly in production by the coordinator (CONCURRENTLY);
--    recorded here so the repository matches the database. It serves every
--    lease/guard read `data_sync_logs WHERE status = 'running' [AND job_type ...]
--    AND started_at >= ...` (pg_stat_statements: 12,5 k calls x 90 ms, 2nd in total
--    time), now also the heavy-job queue recheck (src/lib/job-queue.server.ts).
--    IF NOT EXISTS: a no-op where it exists. (Not CONCURRENTLY here: migrations
--    may run inside a transaction; the partial index holds only running rows.)
CREATE INDEX IF NOT EXISTS data_sync_logs_running_started
  ON public.data_sync_logs (started_at) WHERE status = 'running';

-- 2) The signed-in statement_timeout stays at the Supabase default (8 s): the
--    instance moved to Small and a lower cap would turn legitimate 5-8 s reads into
--    errors (coordinator decision 2026-11-09; "não tire funções"). The Painel still
--    aborts its own dossier reads after 6 s client-side.
