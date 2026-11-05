-- Owner-approved (2026-11-05): automatic FACEIT player links without manual
-- review when strong multi-signal evidence agrees (engine/faceit-identity.ts
-- autoLinkDecision). Recorded with verification_method 'auto_strong' and the
-- evidence summary, so every automatic link stays auditable and revocable.
ALTER TABLE public.faceit_identity_reviews DROP CONSTRAINT IF EXISTS faceit_identity_reviews_verification_method_check;
ALTER TABLE public.faceit_identity_reviews ADD CONSTRAINT faceit_identity_reviews_verification_method_check
  CHECK (verification_method = ANY (ARRAY['manual_admin'::text, 'official_steam_id'::text, 'auto_strong'::text]));
ALTER TABLE public.faceit_identity_reviews ADD COLUMN IF NOT EXISTS evidence text;

CREATE OR REPLACE FUNCTION public.link_faceit_auto(p_player_id uuid, p_faceit_id text, p_canonical_name text,
  p_faceit_name text, p_source_url text, p_evidence text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE mapped uuid; own text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Somente o backend autenticado pode vincular fontes.'; END IF;
  IF p_faceit_id !~ '^[A-Za-z0-9-]{8,100}$' OR length(trim(p_canonical_name)) NOT BETWEEN 1 AND 120 OR
     length(trim(p_faceit_name)) NOT BETWEEN 1 AND 120 OR p_source_url NOT LIKE 'https://www.faceit.com/%' OR
     p_player_id IS NULL OR length(coalesce(p_evidence,'')) NOT BETWEEN 3 AND 400 THEN
    RAISE EXCEPTION 'Parâmetros FACEIT inválidos.';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.players WHERE id=p_player_id) THEN RAISE EXCEPTION 'Jogador não existe.'; END IF;
  SELECT entity_id INTO mapped FROM public.external_ids WHERE source_id='faceit' AND entity_type='player' AND external_id=p_faceit_id FOR UPDATE;
  IF mapped IS NOT NULL AND mapped<>p_player_id THEN RETURN false; END IF;
  SELECT external_id INTO own FROM public.external_ids WHERE source_id='faceit' AND entity_type='player' AND entity_id=p_player_id;
  IF own IS NOT NULL AND own<>p_faceit_id THEN RETURN false; END IF;
  INSERT INTO public.external_ids(source_id,entity_type,entity_id,external_id) VALUES('faceit','player',p_player_id,p_faceit_id)
    ON CONFLICT (source_id,entity_type,external_id) DO NOTHING;
  INSERT INTO public.faceit_identity_reviews(kind,entity_id,faceit_id,canonical_name,faceit_name,source_url,verification_method,evidence)
    VALUES('player',p_player_id,p_faceit_id,p_canonical_name,p_faceit_name,p_source_url,'auto_strong',p_evidence)
    ON CONFLICT(kind,entity_id,faceit_id) DO NOTHING;
  DELETE FROM public.faceit_player_candidates WHERE player_id=p_player_id AND status='pending';
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.link_faceit_auto(uuid,text,text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.link_faceit_auto(uuid,text,text,text,text,text) TO service_role;
