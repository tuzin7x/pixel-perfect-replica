-- 0192 (owner, 2026-11-23): staff roles.
-- admin and moderator see every staff area (Fixers, Operações, wallets); only the owner sees Administração.
-- Every existing has_role(…, 'admin') check (RLS and server) now also accepts moderator and owner;
-- owner-only areas ask for has_role(…, 'owner'). Additive: no row or policy removed.
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'moderator';
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'owner';

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id
      AND (role = _role OR (_role = 'admin'::app_role AND role IN ('moderator'::app_role, 'owner'::app_role)))
  )
$function$;

-- The account that held the admin role when this ran (the owner) becomes the owner.
INSERT INTO public.user_roles (user_id, role)
SELECT user_id, 'owner'::app_role FROM public.user_roles WHERE role = 'admin'::app_role
ON CONFLICT (user_id, role) DO NOTHING;

NOTIFY pgrst, 'reload schema';
