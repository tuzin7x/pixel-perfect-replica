-- Re-audit F11 (2026-11-14): durable, bounded retry of the FACEIT result checks that failed on the
-- network or the rate limit. The webhook answered 202 to `verification_failed`, so FACEIT never sent the
-- event again and nothing else re-tried it: on 2026-11-14 89 receipts were stuck (all faceit_http_429).
--  * verify_attempts: result checks made for the receipt (a missing API key is not counted);
--  * next_verify_at: earliest next attempt; NULL = no retry scheduled (verified, mismatch, or the cap
--    of attempts reached: the row then stays `verification_failed`, final and counted in the job log).
-- The hourly FACEIT job (faceit_auto_verify_job) re-checks at most a few due rows per run.
-- Additive: no row is deleted and no other column changes; R30 isolation is unchanged.
ALTER TABLE public.faceit_webhook_events
  ADD COLUMN IF NOT EXISTS verify_attempts smallint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS next_verify_at timestamptz;

-- The receipts already stuck get one first retry slot (their first check counts as one attempt).
UPDATE public.faceit_webhook_events
   SET verify_attempts = 1, next_verify_at = received_at
 WHERE processing_status = 'verification_failed' AND next_verify_at IS NULL AND verify_attempts = 0;

CREATE INDEX IF NOT EXISTS faceit_webhook_events_retry_idx
  ON public.faceit_webhook_events (next_verify_at)
  WHERE processing_status = 'verification_failed';

NOTIFY pgrst, 'reload schema';
