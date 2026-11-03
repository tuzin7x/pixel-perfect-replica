-- Provisional discovery ONLY. Never add a training link from a nickname.
-- Administrators must corroborate identity before an external_ids FACEIT link.
CREATE TABLE IF NOT EXISTS public.faceit_player_candidates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  faceit_player_id text NOT NULL CHECK(faceit_player_id ~ '^[A-Za-z0-9-]{8,100}$'),
  pandascore_nickname text NOT NULL,
  pandascore_url text NOT NULL CHECK(pandascore_url LIKE 'https://api.pandascore.co/players/%'),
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

-- Record the verification basis. Older human reviews remain manual.
ALTER TABLE public.faceit_identity_reviews
  ADD COLUMN IF NOT EXISTS verification_method text NOT NULL DEFAULT 'manual_admin'
  CHECK (verification_method IN ('manual_admin','official_steam_id'));

-- The scheduled agent can link automatically ONLY when both independently
-- retrieved official provider records contain the exact same SteamID64.
-- Nickname and nationality alone NEVER authorize this RPC.
CREATE OR REPLACE FUNCTION public.link_faceit_by_official_steam(
  p_player_id uuid,p_panda_external_id text,p_faceit_id text,
  p_panda_steam text,p_faceit_steam text,
  p_panda_nickname text,p_faceit_nickname text,
  p_panda_country text,p_faceit_country text,p_faceit_url text
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN
   RAISE EXCEPTION 'Somente o backend pode validar identificadores externos.';
 END IF;
 IF p_panda_steam IS NULL OR p_faceit_steam IS NULL OR
   p_panda_steam !~ '^7656119[0-9]{10}$' OR
   p_faceit_steam IS DISTINCT FROM p_panda_steam OR
   p_faceit_id !~ '^[A-Za-z0-9-]{8,100}$' OR
   trim(lower(p_panda_nickname)) IS DISTINCT FROM trim(lower(p_faceit_nickname)) OR
   p_panda_country IS NULL OR p_faceit_country IS NULL OR
   upper(p_panda_country) IS DISTINCT FROM upper(p_faceit_country) OR
   p_faceit_url NOT LIKE 'https://www.faceit.com/%' OR
   NOT EXISTS (SELECT 1 FROM public.players p
    WHERE p.id=p_player_id AND p.source_id='pandascore'
      AND lower(trim(p.nickname))=lower(trim(p_panda_nickname))) OR
   NOT EXISTS (SELECT 1 FROM public.external_ids
    WHERE source_id='pandascore' AND entity_type='player'
      AND entity_id=p_player_id AND external_id=p_panda_external_id)
 THEN RAISE EXCEPTION 'Identificação FACEIT não comprovada por SteamID oficial.';
 END IF;
 IF EXISTS (SELECT 1 FROM public.external_ids
   WHERE source_id='faceit' AND entity_type='player' AND
     (external_id=p_faceit_id OR entity_id=p_player_id) AND
     (entity_id<>p_player_id OR external_id<>p_faceit_id))
 THEN RAISE EXCEPTION 'Vínculo FACEIT em conflito.';
 END IF;
 INSERT INTO public.external_ids(source_id,entity_type,entity_id,external_id)
 VALUES('faceit','player',p_player_id,p_faceit_id)
 ON CONFLICT (source_id,entity_type,external_id) DO NOTHING;
 INSERT INTO public.faceit_identity_reviews(
  kind,entity_id,faceit_id,canonical_name,faceit_name,source_url,
  verified_by,verification_method)
 VALUES('player',p_player_id,p_faceit_id,p_panda_nickname,p_faceit_nickname,
  p_faceit_url,NULL,'official_steam_id')
 ON CONFLICT(kind,entity_id,faceit_id) DO NOTHING;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.link_faceit_by_official_steam(
 uuid,text,text,text,text,text,text,text,text,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.link_faceit_by_official_steam(
 uuid,text,text,text,text,text,text,text,text,text)
 TO service_role;
