-- 0193 (owner, 2026-11-23): real-time Polymarket fills read on-chain (Polygon, CLOB V2 OrderFilled) by the owner's
-- collector server and posted to /api/public/live/fills. Append-only, one row per (tx, log). Kept apart from
-- wallet_trades (Data API) so the two sources never double count; readers merge them by (tx, wallet, side).
-- Rollback: DROP TABLE public.live_fills.
BEGIN;
CREATE TABLE IF NOT EXISTS public.live_fills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tx_hash text NOT NULL CHECK (tx_hash ~ '^0x[0-9a-f]{64}$'),
  log_index integer NOT NULL CHECK (log_index >= 0),
  block_number bigint NOT NULL,
  block_time timestamptz,
  exchange text NOT NULL,
  wallet text NOT NULL CHECK (wallet ~ '^0x[0-9a-f]{40}$'),
  side text NOT NULL CHECK (side IN ('BUY', 'SELL')),
  token_id text NOT NULL,
  condition_id text NOT NULL,
  outcome_index integer NOT NULL CHECK (outcome_index >= 0),
  outcome text,
  size numeric NOT NULL CHECK (size > 0),
  price numeric NOT NULL CHECK (price > 0 AND price <= 1.0001),
  usd numeric NOT NULL CHECK (usd > 0),
  fee_usd numeric NOT NULL DEFAULT 0,
  match_id uuid REFERENCES public.matches(id) ON DELETE SET NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  source_id text NOT NULL DEFAULT 'polygon-orderfilled-v2',
  source_url text NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tx_hash, log_index)
);
CREATE INDEX IF NOT EXISTS live_fills_condition_idx ON public.live_fills (condition_id, block_time);
CREATE INDEX IF NOT EXISTS live_fills_received_idx ON public.live_fills (received_at DESC);
CREATE INDEX IF NOT EXISTS live_fills_match_idx ON public.live_fills (match_id, block_time DESC);
CREATE TRIGGER live_fills_no_update_delete BEFORE UPDATE OR DELETE ON public.live_fills
  FOR EACH ROW EXECUTE FUNCTION public.wallet_prevent_mutation();
CREATE TRIGGER live_fills_no_truncate BEFORE TRUNCATE ON public.live_fills
  FOR EACH STATEMENT EXECUTE FUNCTION public.wallet_prevent_truncate();
REVOKE ALL ON TABLE public.live_fills FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.live_fills TO authenticated;
GRANT SELECT, INSERT ON TABLE public.live_fills TO service_role;
ALTER TABLE public.live_fills ENABLE ROW LEVEL SECURITY;
CREATE POLICY live_fills_admin_read ON public.live_fills FOR SELECT TO authenticated USING ((SELECT public.has_role(auth.uid(), 'admin')));
COMMIT;
-- Instant on-screen notices for admins (RLS still applies to Realtime).
ALTER PUBLICATION supabase_realtime ADD TABLE public.wallet_match_events, public.live_fills;
NOTIFY pgrst, 'reload schema';
