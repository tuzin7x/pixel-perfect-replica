-- Database-side reaper of stale `running` job rows (2026-11-10; applied by hand that day).
-- The app already closes a worker-bound row after 3 minutes, but only when another job
-- runs. On 2026-11-09 no job started for 32 minutes (14:18-14:51 UTC) and two rows stayed
-- `running` all that time (performance evaluation, defect D1; rubric criterion 8). pg_cron
-- runs inside the database, so this closes any row older than 9 minutes even when the site
-- cannot run. No job of the site lasts that long (HTTP handlers end within ~3 minutes).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'cs2-reap-stale-jobs';
    PERFORM cron.schedule('cs2-reap-stale-jobs', '*/3 * * * *', $job$UPDATE public.data_sync_logs SET status = 'error', finished_at = now(), error_message = 'Interrompida: sem conclusão em 9 minutos; encerrada pelo banco porque nenhum job do site rodou para recolher. Registro preservado.' WHERE status = 'running' AND started_at < now() - interval '9 minutes' AND started_at > now() - interval '2 days'$job$);
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
