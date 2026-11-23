-- 7x NEXT seção 9 (2026-11-23): external alert channel (Telegram). Additive. Each alert is sent at most once per
-- channel (primary key), append-only. Rollback: DROP TABLE public.alert_deliveries.
BEGIN;
CREATE TABLE IF NOT EXISTS public.alert_deliveries (
  alert_key text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('telegram')),
  sent_at timestamptz NOT NULL DEFAULT now(),
  ok boolean NOT NULL,
  detail text,
  PRIMARY KEY (alert_key, channel)
);
CREATE TRIGGER alert_deliveries_no_update_delete BEFORE UPDATE OR DELETE ON public.alert_deliveries
  FOR EACH ROW EXECUTE FUNCTION public.wallet_prevent_mutation();
REVOKE ALL ON TABLE public.alert_deliveries FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.alert_deliveries TO authenticated;
GRANT SELECT, INSERT ON TABLE public.alert_deliveries TO service_role;
ALTER TABLE public.alert_deliveries ENABLE ROW LEVEL SECURITY;
CREATE POLICY alert_deliveries_admin_read ON public.alert_deliveries FOR SELECT TO authenticated USING ((SELECT public.has_role(auth.uid(), 'admin')));
COMMIT;
NOTIFY pgrst, 'reload schema';
