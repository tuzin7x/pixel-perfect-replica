-- Enable database-driven fanout to logged-in CS2 Intelligence clients.
-- This is additive and idempotent. Never publish credentials or admin logs.
-- RLS SELECT permissions on each table still govern Realtime visibility.
DO $$
DECLARE
  t text;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime') THEN
    RAISE EXCEPTION 'supabase_realtime publication is missing';
  END IF;
  FOREACH t IN ARRAY ARRAY[
    'matches','match_maps','team_statistics',
    'predictions','bot_picks','data_sources'
  ] LOOP
    IF to_regclass('public.'||t) IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
       WHERE pubname='supabase_realtime'
         AND schemaname='public' AND tablename=t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I',t);
    END IF;
  END LOOP;
END $$;

-- Read-only viewers never gain new INSERT/UPDATE/DELETE privileges.
-- Do not use REPLICA IDENTITY FULL: updates need only new fields + primary key.
