-- Bug review 2026-11-09: overlap losers of the settlement (and now research) lease write
-- status 'skipped', but the enum only had running/success/partial/error, so the update
-- failed, the row stayed 'running' and the reaper closed it as a false "worker encerrado"
-- error that entered the health streaks. AGENTS.md and integration-health already expect it.
ALTER TYPE public.sync_status ADD VALUE IF NOT EXISTS 'skipped';
