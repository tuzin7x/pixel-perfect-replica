-- Cosmetic member titles ("cargos") granted by the owner from Admin. They never
-- grant permissions: admin stays the user_roles 'admin' role (owner only).
-- The owner's DEV badge derives from that admin role, not from this table.
CREATE TABLE IF NOT EXISTS public.member_titles (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL,
  granted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT member_titles_known CHECK (title IN ('moderador','vip','analista','membro'))
);
REVOKE ALL ON public.member_titles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.member_titles TO authenticated;
GRANT ALL ON public.member_titles TO service_role;
ALTER TABLE public.member_titles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Signed-in read titles" ON public.member_titles;
CREATE POLICY "Signed-in read titles" ON public.member_titles FOR SELECT TO authenticated USING (true);
