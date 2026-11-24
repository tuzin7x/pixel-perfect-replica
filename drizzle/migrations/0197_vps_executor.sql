-- Real orders executed by the owner's Stockholm server (owner 2026-11-24): the Polymarket key lives only on that
-- server; the site queues manual orders for it and records every copy it sends. Nothing is dropped or rewritten.
ALTER TABLE public.real_orders ADD COLUMN IF NOT EXISTS executor text NOT NULL DEFAULT 'site';
ALTER TABLE public.real_orders DROP CONSTRAINT IF EXISTS real_orders_executor_check;
ALTER TABLE public.real_orders ADD CONSTRAINT real_orders_executor_check CHECK (executor IN ('site', 'vps'));
ALTER TABLE public.real_orders ADD COLUMN IF NOT EXISTS detected_at timestamptz;
ALTER TABLE public.real_orders ADD COLUMN IF NOT EXISTS sent_at timestamptz;
ALTER TABLE public.real_orders ADD COLUMN IF NOT EXISTS market_slug text;
CREATE INDEX IF NOT EXISTS real_orders_vps_queue ON public.real_orders (executor, status, created_at DESC);

ALTER TABLE public.trading_settings ADD COLUMN IF NOT EXISTS executor text NOT NULL DEFAULT 'vps';
ALTER TABLE public.trading_settings DROP CONSTRAINT IF EXISTS trading_settings_executor_check;
ALTER TABLE public.trading_settings ADD CONSTRAINT trading_settings_executor_check CHECK (executor IN ('site', 'vps'));
ALTER TABLE public.trading_settings ADD COLUMN IF NOT EXISTS copy_markets text[] NOT NULL DEFAULT '{btc5m}';

-- Test limits chosen by the owner for the first days (2026-11-24): US$ 2 per order, US$ 10 per day; copies of
-- source buys of US$ 20 or more in the Bitcoin 5-minute markets.
UPDATE public.trading_settings SET max_order_cents = 200, max_day_cents = 1000, copy_min_source_usd = 20 WHERE id;

NOTIFY pgrst, 'reload schema';
