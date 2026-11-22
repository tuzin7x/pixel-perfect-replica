-- Live wallet/market links require one unambiguous fixture owner per condition.
-- The legacy UNIQUE(match_id,condition_id) allows the same on-chain condition
-- to be assigned to two different matches. Refuse conflicting historical data.
-- This migration only creates a unique index; it does not rewrite old links.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $verify$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.match_market_links
    GROUP BY lower(condition_id)
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'wallet_market_links_conflicting_conditions';
  END IF;
END
$verify$;

CREATE UNIQUE INDEX match_market_links_unique_condition_ci
  ON public.match_market_links (lower(condition_id));

COMMIT;
