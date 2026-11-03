-- Etapa 2: least-privilege reads for tables no signed-in user screen needs.
-- external_ids: internal provider-ID mapping; only server code and admin tools read it.
-- map_pool_periods: no product screen reads it.
-- player_statistics: no product screen reads rows; the coverage count uses server access.
-- Rollback: recreate the "Signed-in read" policy FOR SELECT TO authenticated USING (true).
DROP POLICY IF EXISTS "Signed-in read" ON public.external_ids;
CREATE POLICY "Admins read external ids" ON public.external_ids
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Signed-in read" ON public.map_pool_periods;
CREATE POLICY "Admins read map pool periods" ON public.map_pool_periods
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Signed-in read" ON public.player_statistics;
CREATE POLICY "Admins read player statistics" ON public.player_statistics
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));