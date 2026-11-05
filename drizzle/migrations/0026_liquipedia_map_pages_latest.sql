-- Ongoing tournaments (a series in the last 3 days) are re-read every ~45 min
-- so finished maps reach the 90-day stats quickly. Applied 2026-11-05.
ALTER TABLE public.liquipedia_map_pages ADD COLUMN IF NOT EXISTS latest_match_at timestamptz;
CREATE INDEX IF NOT EXISTS lp_map_pages_latest ON public.liquipedia_map_pages (latest_match_at DESC NULLS LAST);
