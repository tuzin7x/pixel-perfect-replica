-- Liquipedia map-history backfill (owner-approved 2026-11-11, R09): the regular collector keeps
-- only the last 200 days, so the ML training period (Aug 2024 on) had no per-map results. This
-- is the reading queue of a ONE-TIME walk back through the S/A/B/C tournament categories, at the
-- same pace as the regular collector (official MediaWiki API, shared DB gate >= 2 s, at most 4
-- requests per run). Its own tables, so the live queue (`liquipedia_map_pages`) is untouched;
-- results go to `liquipedia_map_results` / `liquipedia_map_vetoes` with ON CONFLICT DO NOTHING.
-- Admin-only plumbing: service role writes, admins read.

CREATE TABLE IF NOT EXISTS public.liquipedia_backfill_pages (
  title text PRIMARY KEY CHECK (char_length(title) BETWEEN 1 AND 200),
  tier text,
  parent_title text,
  discovered_at timestamptz NOT NULL DEFAULT now(),
  fetched_at timestamptz,
  status text CHECK (status IN ('ok', 'old', 'empty', 'missing', 'skipped')),
  attempts smallint NOT NULL DEFAULT 0,
  matches_found integer NOT NULL DEFAULT 0,
  maps_stored integer NOT NULL DEFAULT 0,
  page_id text,
  revision_id text,
  source_id text NOT NULL DEFAULT 'liquipedia' CHECK (source_id = 'liquipedia'),
  source_url text
);
CREATE INDEX IF NOT EXISTS lp_backfill_pages_todo ON public.liquipedia_backfill_pages (discovered_at, title) WHERE fetched_at IS NULL;

-- One row per category: where its listing stopped (`cmcontinue`) and whether it ended.
CREATE TABLE IF NOT EXISTS public.liquipedia_backfill_state (
  key text PRIMARY KEY CHECK (char_length(key) BETWEEN 1 AND 40),
  cursor text CHECK (cursor IS NULL OR char_length(cursor) <= 400),
  done boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON public.liquipedia_backfill_pages, public.liquipedia_backfill_state FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.liquipedia_backfill_pages, public.liquipedia_backfill_state TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.liquipedia_backfill_pages, public.liquipedia_backfill_state TO service_role;
ALTER TABLE public.liquipedia_backfill_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.liquipedia_backfill_state ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read backfill queue" ON public.liquipedia_backfill_pages;
CREATE POLICY "Admins read backfill queue" ON public.liquipedia_backfill_pages FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
DROP POLICY IF EXISTS "Admins read backfill state" ON public.liquipedia_backfill_state;
CREATE POLICY "Admins read backfill state" ON public.liquipedia_backfill_state FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

COMMENT ON TABLE public.liquipedia_backfill_pages IS
  'Reading queue of the one-time Liquipedia map-history backfill (Aug 2024 on). Plumbing only; results live in liquipedia_map_results (CC BY-SA 3.0, Liquipedia contributors).';

NOTIFY pgrst, 'reload schema';
