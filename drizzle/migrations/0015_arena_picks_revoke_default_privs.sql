-- Default privileges had also given authenticated UPDATE/DELETE/MAINTAIN on
-- arena_picks. RLS + trigger already blocked them; revoke for least privilege.
REVOKE ALL ON public.arena_picks FROM authenticated, anon;
GRANT SELECT, INSERT ON public.arena_picks TO authenticated;