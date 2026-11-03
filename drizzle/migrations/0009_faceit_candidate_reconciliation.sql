-- Provisional discovery ONLY. Never add a training link from a nickname.
-- Administrators must corroborate identity before an external_ids FACEIT link.
CREATE TABLE IF NOT EXISTS public.faceit_player_candidates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  faceit_player_id text NOT NULL CHECK(faceit_player_id ~ '^[A-Za-z0-9-]{8,100}$'),
  pandascore_nickname text NOT NULL,
  faceit_nickname text NOT NULL,
  pandascore_country text,
  faceit_country text,
  faceit_url text NOT NULL CHECK(faceit_url LIKE 'https://www.faceit.com/%'),
  reason text NOT NULL DEFAULT 'nickname_and_country_candidate',
  discovered_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending'
    CHECK(status IN ('pending','rejected')),
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  UNIQUE(player_id,faceit_player_id)
);
CREATE INDEX IF NOT EXISTS faceit_player_candidates_review_idx
  ON public.faceit_player_candidates(status,discovered_at DESC);

ALTER TABLE public.faceit_player_candidates ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.faceit_player_candidates TO service_role;
GRANT SELECT ON public.faceit_player_candidates TO authenticated;
DROP POLICY IF EXISTS "Admin views FACEIT player candidates"
  ON public.faceit_player_candidates;
CREATE POLICY "Admin views FACEIT player candidates"
  ON public.faceit_player_candidates FOR SELECT TO authenticated
  USING(public.has_role(auth.uid(),'admin'));

-- Rejection is done by the authorized server using service_role.
-- An approved match is written atomically to external_ids and
-- faceit_identity_reviews through link_verified_faceit_identity().
