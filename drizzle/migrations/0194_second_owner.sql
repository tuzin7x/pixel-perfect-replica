-- 0194 (owner, 2026-11-23): a second account receives the owner role, at the owner's request.
-- Additive: one row, nothing removed. The account is named by its id (no e-mail in the repository).
INSERT INTO public.user_roles (user_id, role)
SELECT id, 'owner'::app_role FROM auth.users WHERE id = '8d13255f-d2d2-4d20-807f-64a265303769'
ON CONFLICT (user_id, role) DO NOTHING;

NOTIFY pgrst, 'reload schema';
