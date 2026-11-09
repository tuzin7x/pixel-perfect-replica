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

-- 2) Signed-in (browser) requests: statement_timeout 8 s (Supabase default, read
--    from pg_roles on 2026-11-09) -> 5 s. Every user read of the product returns
--    in < 0,5 s on an idle instance; under saturation an 8-s query held one of the
--    few PostgREST pool connections that the jobs and the other users also need.
--    The Painel already tolerates a failed dossier group (Promise.allSettled +
--    pick memory) and its reads also abort client-side after 6 s
--    (DOSSIER_READ_TIMEOUT_MS). Jobs use the service role and are NOT affected
--    (service_role has no own setting; it keeps the authenticator's 8 s).
--    PostgREST applies impersonated-role settings per transaction; the NOTIFY
--    reloads its cached role settings.
ALTER ROLE authenticated SET statement_timeout = '5s';
NOTIFY pgrst, 'reload config';
