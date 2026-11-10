-- Liquipedia media links (Analista Esportivo v1, 2026-11-10). Tournament pages list interviews,
-- articles and videos as {{ExternalMediaLink|date=|link=|title=|by=|of=|player=|type=}} next to a
-- {{TeamIcon|team}}. The map collector ALREADY downloads that wikitext (official MediaWiki API,
-- shared 2 s gate, <= 4 requests per run): the entries are read from it with ZERO new requests and
-- stored here, one row per (page, entry, team). The match page shows them as dated news of the two
-- teams (free source; the paid web search is no longer called).
-- Display only: no model, pick, tier or gate reads this table.
-- Internal plumbing: admin-only read, service role inserts, append-only (a corrected entry on the
-- page becomes a NEW row; readers keep the most recently fetched one per link).
-- Attribution: Liquipedia contributors, CC BY-SA 3.0 (source_url = the page revision read).

CREATE TABLE IF NOT EXISTS public.liquipedia_media_links (
  id bigserial PRIMARY KEY,
  page_title text NOT NULL CHECK (length(page_title) BETWEEN 1 AND 200),
  -- Liquipedia team-template name (lower-case, canonical when known); '' = entry without a team icon.
  team_name text NOT NULL DEFAULT '' CHECK (length(team_name) <= 80),
  published_on date NOT NULL CHECK (published_on >= DATE '2012-01-01' AND published_on <= DATE '2100-12-31'),
  url text NOT NULL CHECK (url ~ '^https?://' AND length(url) <= 500),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  outlet text CHECK (length(outlet) <= 80),
  author text CHECK (length(author) <= 120),
  player text CHECK (length(player) <= 120),
  kind text CHECK (length(kind) <= 40),
  language text CHECK (length(language) <= 20),
  revision_id text CHECK (length(revision_id) <= 40),
  parser_version text NOT NULL CHECK (length(parser_version) <= 40),
  -- Set by the trigger: md5 of (url, team, date, title). One row per page and entry version.
  item_key text NOT NULL DEFAULT '',
  source_id text NOT NULL DEFAULT 'liquipedia' CHECK (source_id = 'liquipedia'),
  source_url text NOT NULL CHECK (source_url ~ '^https://liquipedia\.net/' AND length(source_url) <= 300),
  fetched_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (page_title, item_key)
);
CREATE INDEX IF NOT EXISTS liquipedia_media_links_team_day ON public.liquipedia_media_links (team_name, published_on DESC);
CREATE INDEX IF NOT EXISTS liquipedia_media_links_day ON public.liquipedia_media_links (published_on DESC);

-- service_role too: Supabase default privileges give it ALL (UPDATE, DELETE, TRUNCATE) on a new table.
REVOKE ALL ON public.liquipedia_media_links FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.liquipedia_media_links TO authenticated;
GRANT SELECT, INSERT ON public.liquipedia_media_links TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.liquipedia_media_links_id_seq TO service_role;
ALTER TABLE public.liquipedia_media_links ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read liquipedia_media_links" ON public.liquipedia_media_links;
CREATE POLICY "Admins read liquipedia_media_links" ON public.liquipedia_media_links
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- Append-only, dated by the server clock; the entry key is computed here so the writer's
-- ON CONFLICT (page_title, item_key) DO NOTHING ignores an entry it has already stored.
CREATE OR REPLACE FUNCTION public.guard_liquipedia_media_link()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'liquipedia_media_link_immutable' USING ERRCODE = 'check_violation'; END IF;
  NEW.item_key := md5(NEW.url || E'\n' || NEW.team_name || E'\n' || to_char(NEW.published_on, 'YYYY-MM-DD') || E'\n' || NEW.title);
  NEW.fetched_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS liquipedia_media_links_guard ON public.liquipedia_media_links;
CREATE TRIGGER liquipedia_media_links_guard BEFORE INSERT OR UPDATE OR DELETE ON public.liquipedia_media_links
  FOR EACH ROW EXECUTE FUNCTION public.guard_liquipedia_media_link();
-- TRUNCATE fires no row trigger: refused for every role by a statement trigger (same function, TG_OP = 'TRUNCATE').
DROP TRIGGER IF EXISTS liquipedia_media_links_no_truncate ON public.liquipedia_media_links;
CREATE TRIGGER liquipedia_media_links_no_truncate BEFORE TRUNCATE ON public.liquipedia_media_links
  FOR EACH STATEMENT EXECUTE FUNCTION public.guard_liquipedia_media_link();

COMMENT ON TABLE public.liquipedia_media_links IS
  'Interviews/articles/videos listed on Liquipedia tournament pages next to a team icon (ExternalMediaLink), append-only. Display only. Liquipedia contributors, CC BY-SA 3.0.';

NOTIFY pgrst, 'reload schema';
