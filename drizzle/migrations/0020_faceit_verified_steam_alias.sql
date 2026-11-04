-- 0020: FACEIT nickname aliases verified by identical SteamID64 from two
-- independent authenticated provider responses. This replaces the old
-- nickname-equality restriction. No similarity/country heuristic authorizes
-- a link; only exact SteamID64 on both sides does. Called by service_role.
-- Keep the same RPC signature so callers on the site remain compatible.
CREATE OR REPLACE FUNCTION public.link_faceit_by_official_steam(
  p_player_id uuid,p_panda_external_id text,p_faceit_id text,
  p_panda_steam text,p_faceit_steam text,
  p_panda_nickname text,p_faceit_nickname text,
  p_panda_country text,p_faceit_country text,p_faceit_url text
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF current_setting('request.jwt.claim.role',true) IS DISTINCT FROM 'service_role' THEN
   RAISE EXCEPTION 'Somente o backend pode validar identificadores externos.';
 END IF;
 IF p_panda_steam IS NULL OR p_faceit_steam IS NULL OR
   p_panda_steam !~ '^7656119[0-9]{10}$' OR
   p_faceit_steam IS DISTINCT FROM p_panda_steam OR
   p_faceit_id !~ '^[A-Za-z0-9-]{8,100}
   p_faceit_nickname IS NULL OR length(trim(p_faceit_nickname))<2 OR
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
 TO service_role; OR
   p_panda_external_id !~ '^[0-9]{1,18}
   p_faceit_nickname IS NULL OR length(trim(p_faceit_nickname))<2 OR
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
 TO service_role; OR
   p_faceit_nickname IS NULL OR length(trim(p_faceit_nickname))<2 OR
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
