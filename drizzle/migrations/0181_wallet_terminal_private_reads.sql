-- Requires 0180_wallet_tracking and the existing app_role helper.
-- Restrict only the Terminal's member reads. Preserve service-role access and immutable rows.
BEGIN;

DO $policies$
DECLARE
  target text;
BEGIN
  FOREACH target IN ARRAY ARRAY[
    'wallet_addresses',
    'wallet_trades',
    'wallet_positions',
    'wallet_analytics',
    'match_market_links',
    'trade_anomalies',
    'match_anomaly_scores',
    'wallet_activity_timeline'
  ] LOOP
    EXECUTE format(
      'ALTER POLICY wallet_signed_in_read ON public.%I USING ((SELECT public.has_role(auth.uid(), ''admin'')))',
      target
    );
  END LOOP;
END
$policies$;

COMMIT;
NOTIFY pgrst, 'reload schema';
