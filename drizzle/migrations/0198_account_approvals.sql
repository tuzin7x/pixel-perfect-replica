-- Closed site (owner 2026-11-24): a new account waits for the owner's approval before seeing anything.
-- Every account that exists today is approved; new sign-ups start "pending".
CREATE TABLE IF NOT EXISTS public.account_approvals (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  source_id text NOT NULL DEFAULT 'site',
  source_url text,
  fetched_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.account_approvals (user_id, email, status, decided_at)
  SELECT id, email, 'approved', now() FROM auth.users ON CONFLICT (user_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.handle_new_user_approval() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.account_approvals (user_id, email, status) VALUES (NEW.id, NEW.email, 'pending')
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS on_auth_user_created_approval ON auth.users;
CREATE TRIGGER on_auth_user_created_approval AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user_approval();

ALTER TABLE public.account_approvals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.account_approvals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.account_approvals TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.account_approvals TO service_role;
DROP POLICY IF EXISTS account_approvals_own ON public.account_approvals;
CREATE POLICY account_approvals_own ON public.account_approvals FOR SELECT TO authenticated USING (user_id = auth.uid());

NOTIFY pgrst, 'reload schema';
