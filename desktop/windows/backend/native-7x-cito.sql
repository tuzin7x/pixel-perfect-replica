BEGIN;

CREATE TABLE IF NOT EXISTS native_7x.cito_polymarket_scope (
  match_id uuid PRIMARY KEY REFERENCES public.matches(id),
  cito_id text NOT NULL UNIQUE,
  condition_id text NOT NULL UNIQUE,
  verified_at timestamptz NOT NULL
);
ALTER TABLE native_7x.cito_polymarket_scope ADD COLUMN IF NOT EXISTS provider_swapped boolean NOT NULL DEFAULT false;
ALTER TABLE native_7x.cito_polymarket_scope ADD COLUMN IF NOT EXISTS poly_books jsonb NOT NULL DEFAULT '[]';
ALTER TABLE native_7x.cito_polymarket_scope ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS native_7x.cito_team_art (
  team_id uuid PRIMARY KEY REFERENCES public.teams(id),
  remote_url text NOT NULL,
  file_name text CHECK(file_name ~ '^[a-f0-9]{64}[.]png$')
);
ALTER TABLE native_7x.cito_team_art ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION native_7x.cito_team(cito_id text, label text)
RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE found_id uuid;
DECLARE options uuid[];
BEGIN
  SELECT e.entity_id INTO found_id FROM public.external_ids e JOIN public.teams t ON t.id=e.entity_id
    WHERE e.source_id='cito' AND e.entity_type='team' AND e.external_id=cito_id;
  IF found_id IS NOT NULL THEN RETURN found_id; END IF;
  SELECT array_agg(t.id) INTO options FROM public.teams t
    WHERE regexp_replace(lower(t.name),'[^a-z0-9]','','g')=regexp_replace(lower(label),'[^a-z0-9]','','g');
  IF COALESCE(cardinality(options),0)>1 THEN RETURN NULL; END IF;
  found_id := options[1];
  IF found_id IS NULL THEN
    INSERT INTO public.teams(name,slug,source_id,source_url,fetched_at)
      VALUES (label,cito_id,'cito','https://citoapi.com/docs/api/cs2/',now())
      ON CONFLICT(slug) DO UPDATE SET slug=EXCLUDED.slug RETURNING id INTO found_id;
  END IF;
  INSERT INTO public.external_ids(source_id,entity_type,external_id,entity_id,source_url,fetched_at)
    VALUES ('cito','team',cito_id,found_id,'https://citoapi.com/docs/api/cs2/',now())
    ON CONFLICT(source_id,entity_type,external_id) DO NOTHING;
  RETURN found_id;
END;
$$;
REVOKE ALL ON FUNCTION native_7x.cito_team(text,text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.sevenx_import_cito_markets(incoming jsonb, previously_linked_results jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE item jsonb;
DECLARE sibling jsonb;
DECLARE match_uuid uuid;
DECLARE condition_match uuid;
DECLARE match_options uuid[];
DECLARE a uuid;
DECLARE b uuid;
DECLARE tournament uuid;
DECLARE starts timestamptz;
DECLARE old public.matches%ROWTYPE;
DECLARE condition text;
DECLARE provider text;
DECLARE updated_count integer := 0;
DECLARE finished_count integer := 0;
DECLARE skipped integer := 0;
DECLARE maps_required integer;
DECLARE provider_score1 integer;
DECLARE provider_score2 integer;
BEGIN
  IF auth.jwt() ->> 'role' IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Importação exclusiva do backend do 7x' USING ERRCODE='42501';
  END IF;
  IF jsonb_array_length(incoming)>150 OR jsonb_array_length(previously_linked_results)>150 THEN
    RAISE EXCEPTION 'Lote Cito fora do limite';
  END IF;
  PERFORM pg_advisory_xact_lock(71334,1);
  FOR item IN SELECT value FROM jsonb_array_elements(incoming) LOOP
    match_uuid := NULL;
    condition_match := NULL;
    condition := item ->> 'condition';
    provider := item ->> 'id';
    IF condition !~ '^0x[0-9a-f]{64}$' OR provider !~ '^cs2-match-[0-9]+$'
      OR item ->> 'status' NOT IN ('upcoming','live') THEN CONTINUE; END IF;
    starts := (item ->> 'starts')::timestamptz;
    a := native_7x.cito_team(item #>> '{teamIds,0}',item #>> '{teams,0}');
    b := native_7x.cito_team(item #>> '{teamIds,1}',item #>> '{teams,1}');
    IF a IS NULL OR b IS NULL OR a=b THEN skipped := skipped+1; CONTINUE; END IF;
    SELECT e.entity_id INTO match_uuid FROM public.external_ids e JOIN public.matches m ON m.id=e.entity_id
      WHERE e.source_id='cito' AND e.entity_type='match' AND e.external_id=provider;
    SELECT l.match_id INTO condition_match FROM public.match_market_links l WHERE lower(l.condition_id)=condition;
    IF match_uuid IS NOT NULL AND condition_match IS NOT NULL AND match_uuid<>condition_match THEN
      skipped := skipped+1; CONTINUE;
    END IF;
    match_uuid := COALESCE(match_uuid,condition_match);
    IF match_uuid IS NULL THEN
      SELECT array_agg(m.id) INTO match_options FROM public.matches m
        WHERE m.scheduled_at BETWEEN starts-interval '90 minutes' AND starts+interval '90 minutes'
          AND m.format=(item ->> 'format')::public.match_format
          AND ((m.team1_id=a AND m.team2_id=b) OR (m.team1_id=b AND m.team2_id=a));
      IF COALESCE(cardinality(match_options),0)>1 THEN skipped := skipped+1; CONTINUE; END IF;
      match_uuid := match_options[1];
    END IF;
    IF match_uuid IS NOT NULL THEN
      SELECT * INTO old FROM public.matches WHERE id=match_uuid;
      IF old.status::text IN ('finished','cancelled') OR old.team1_id IS NULL OR old.team2_id IS NULL
         OR NOT ((old.team1_id=a AND old.team2_id=b) OR (old.team1_id=b AND old.team2_id=a))
         OR EXISTS (SELECT FROM native_7x.cito_polymarket_scope s WHERE s.match_id=match_uuid AND s.cito_id<>provider)
      THEN skipped := skipped+1; CONTINUE; END IF;
    END IF;
    INSERT INTO public.tournaments(name,slug,source_id,source_url,fetched_at)
      VALUES (item ->> 'eventName',item ->> 'eventId','cito','https://citoapi.com/docs/api/cs2/',now())
      ON CONFLICT(slug) DO UPDATE SET name=EXCLUDED.name,fetched_at=EXCLUDED.fetched_at
      RETURNING id INTO tournament;
    IF match_uuid IS NULL THEN
      INSERT INTO public.matches(team1_id,team2_id,tournament_id,scheduled_at,format,stage,status,source_id,source_url,fetched_at)
      VALUES(a,b,tournament,starts,(item ->> 'format')::public.match_format,item ->> 'stage',
        (item ->> 'status')::public.match_status,'cito','https://citoapi.com/docs/api/cs2/',now()) RETURNING id INTO match_uuid;
    ELSE
      UPDATE public.matches m SET scheduled_at=starts, status=(CASE WHEN m.status='live' THEN 'live'
        ELSE item ->> 'status' END)::public.match_status, source_id='cito',
        source_url='https://citoapi.com/docs/api/cs2/',fetched_at=now() WHERE m.id=match_uuid;
    END IF;
    INSERT INTO public.external_ids(source_id,entity_type,external_id,entity_id,source_url,fetched_at)
      VALUES('cito','match',provider,match_uuid,'https://citoapi.com/docs/api/cs2/',now())
      ON CONFLICT(source_id,entity_type,external_id) DO NOTHING;
    INSERT INTO public.match_market_links(match_id,condition_id,market_name,outcome_0_condition,outcome_1_condition)
      VALUES(match_uuid,condition,item ->> 'marketName',item ->> 'outcome0',item ->> 'outcome1') ON CONFLICT DO NOTHING;
    IF NOT EXISTS (SELECT FROM public.match_market_links l WHERE lower(l.condition_id)=condition AND l.match_id=match_uuid)
      THEN RAISE EXCEPTION 'O mercado Cito/Polymarket foi vinculado a outra partida'; END IF;
    FOR sibling IN SELECT value FROM jsonb_array_elements(item -> 'siblings') LOOP
      INSERT INTO public.match_market_links(match_id,condition_id,market_name,outcome_0_condition,outcome_1_condition)
        SELECT match_uuid,sibling ->> 'condition',sibling ->> 'marketName',sibling ->> 'outcome0',sibling ->> 'outcome1'
        WHERE sibling ->> 'condition' ~ '^0x[0-9a-f]{64}$' ON CONFLICT DO NOTHING;
    END LOOP;
    INSERT INTO native_7x.cito_polymarket_scope(match_id,cito_id,condition_id,verified_at,provider_swapped,poly_books)
      SELECT match_uuid,provider,condition,now(),m.team1_id=b,COALESCE(item->'polyBooks','[]'::jsonb)
      FROM public.matches m WHERE m.id=match_uuid
      ON CONFLICT(match_id) DO UPDATE SET condition_id=EXCLUDED.condition_id,verified_at=EXCLUDED.verified_at,poly_books=EXCLUDED.poly_books,
        provider_swapped=EXCLUDED.provider_swapped;
    INSERT INTO native_7x.cito_team_art AS old_art(team_id,remote_url)
      SELECT team_id,url FROM (VALUES(a,item#>>'{logos,0}'),(b,item#>>'{logos,1}')) AS logos(team_id,url)
      WHERE url ~ '^https://api[.]citoapi[.]com/(img/m/|api/v1/public/images/)[a-zA-Z0-9/_.-]+$'
    ON CONFLICT(team_id) DO UPDATE SET remote_url=EXCLUDED.remote_url,file_name=NULL
      WHERE old_art.remote_url IS DISTINCT FROM EXCLUDED.remote_url;
    updated_count := updated_count+1;
  END LOOP;

  FOR item IN SELECT value FROM jsonb_array_elements(previously_linked_results) LOOP
    SELECT m.* INTO old FROM native_7x.cito_polymarket_scope s JOIN public.matches m ON m.id=s.match_id
      WHERE s.cito_id=item ->> 'id' AND m.status::text NOT IN ('finished','cancelled');
    IF NOT FOUND OR item ->> 'status' NOT IN ('finished','cancelled','postponed') THEN CONTINUE; END IF;
    SELECT entity_id INTO a FROM public.external_ids WHERE source_id='cito' AND entity_type='team' AND external_id=item #>> '{teamIds,0}';
    SELECT entity_id INTO b FROM public.external_ids WHERE source_id='cito' AND entity_type='team' AND external_id=item #>> '{teamIds,1}';
    IF a IS NULL OR b IS NULL OR NOT ((old.team1_id=a AND old.team2_id=b) OR (old.team1_id=b AND old.team2_id=a)) THEN CONTINUE; END IF;
    provider_score1 := NULL;
    provider_score2 := NULL;
    IF item ->> 'status'='finished' THEN
      maps_required := CASE upper(old.format::text) WHEN 'BO1' THEN 1 WHEN 'BO3' THEN 2 WHEN 'BO5' THEN 3 END;
      IF maps_required IS NULL OR COALESCE(item->>'score1','') !~ '^[0-3]$'
        OR COALESCE(item->>'score2','') !~ '^[0-3]$' THEN CONTINUE; END IF;
      provider_score1 := (item->>'score1')::integer;
      provider_score2 := (item->>'score2')::integer;
      IF greatest(provider_score1,provider_score2)<>maps_required OR provider_score1=provider_score2
        THEN CONTINUE; END IF;
    END IF;
    UPDATE public.matches m SET status=(item ->> 'status')::public.match_status,
      team1_score=CASE WHEN old.team1_id=a THEN provider_score1 ELSE provider_score2 END,
      team2_score=CASE WHEN old.team2_id=b THEN provider_score2 ELSE provider_score1 END,
      winner_team_id=CASE WHEN provider_score1>provider_score2 THEN a WHEN provider_score2>provider_score1 THEN b END,
      fetched_at=now()
      WHERE m.id=old.id;
    IF item ->> 'status'='finished' THEN finished_count:=finished_count+1; END IF;
  END LOOP;
  RETURN jsonb_build_object('verified',updated_count,'results',finished_count,'skipped',skipped);
END;
$$;
REVOKE ALL ON FUNCTION public.sevenx_import_cito_markets(jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_import_cito_markets(jsonb,jsonb) TO service_role;
COMMIT;
NOTIFY pgrst, 'reload schema';
