-- Event type (LAN / online) of Liquipedia tournament pages, read from the
-- `|type=` of {{Infobox league}} in wikitext the map collector ALREADY downloads
-- (no extra request). Display/context only: shown as "LAN" / "Online" /
-- "não encontrado" in the match context, never a model input. CC BY-SA 3.0.
-- The table stays admin-only plumbing (migration 0025); service role writes.
ALTER TABLE public.liquipedia_map_pages ADD COLUMN IF NOT EXISTS event_type text;
ALTER TABLE public.liquipedia_map_pages DROP CONSTRAINT IF EXISTS lp_map_pages_event_type;
ALTER TABLE public.liquipedia_map_pages ADD CONSTRAINT lp_map_pages_event_type
  CHECK (event_type IS NULL OR event_type IN ('offline', 'online', 'hybrid'));
