-- Anti-abuse: deleting and re-creating the row would reset the nickname
-- cooldown. The row is removed only with the account (ON DELETE CASCADE).
DROP POLICY IF EXISTS "Own arena profile delete" ON public.arena_profiles;
REVOKE DELETE ON public.arena_profiles FROM authenticated;