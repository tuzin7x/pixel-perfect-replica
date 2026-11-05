-- Presence (owner-requested 2026-11-05): last time each signed-in user had the
-- site open. Written only by the authenticated `pingPresence` server function
-- (service role, server clock); read server-side for the Arena leaderboard of
-- members who chose a visible profile. No browser grants.
CREATE TABLE IF NOT EXISTS public.user_presence (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.user_presence FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.user_presence TO service_role;
ALTER TABLE public.user_presence ENABLE ROW LEVEL SECURITY;
