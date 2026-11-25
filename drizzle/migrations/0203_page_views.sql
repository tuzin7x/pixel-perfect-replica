-- 0203 (owner, 2026-11-25): which pages people really open, to cut what nobody uses. One row per page opened by a
-- signed-in, approved account: the path with ids replaced by ":id" (never a query string), the time and the account.
-- Written only by the server (service role); read only by admins. Append-only. Rollback: DROP TABLE public.page_views.
BEGIN;
CREATE TABLE IF NOT EXISTS public.page_views (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL,
  path text NOT NULL CHECK (length(path) BETWEEN 1 AND 120 AND path ~ '^/[A-Za-z0-9/:._-]*$'),
  viewed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS page_views_viewed_idx ON public.page_views (viewed_at DESC);
CREATE INDEX IF NOT EXISTS page_views_path_idx ON public.page_views (path, viewed_at DESC);
CREATE TRIGGER page_views_no_update_delete BEFORE UPDATE OR DELETE ON public.page_views
  FOR EACH ROW EXECUTE FUNCTION public.wallet_prevent_mutation();
CREATE TRIGGER page_views_no_truncate BEFORE TRUNCATE ON public.page_views
  FOR EACH STATEMENT EXECUTE FUNCTION public.wallet_prevent_truncate();
REVOKE ALL ON TABLE public.page_views FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.page_views TO authenticated;
GRANT SELECT, INSERT ON TABLE public.page_views TO service_role;
ALTER TABLE public.page_views ENABLE ROW LEVEL SECURITY;
CREATE POLICY page_views_admin_read ON public.page_views FOR SELECT TO authenticated USING ((SELECT public.has_role(auth.uid(), 'admin')));
COMMIT;
NOTIFY pgrst, 'reload schema';
