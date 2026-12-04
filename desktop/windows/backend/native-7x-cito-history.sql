-- Histórico de partidas 100% Cito (substitui a PandaScore, parada desde 2026-11-26).
-- Grava resultados finalizados em public.matches (o que o Elo e o ML leem) e os placares
-- por mapa em public.liquipedia_map_results (tabela genérica de mapas do ML, source_id='cito').
BEGIN;

-- Nome normalizado sem sufixos de organização ("Axorfy Gaming" = "AXORFY").
CREATE OR REPLACE FUNCTION native_7x.team_core(n text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = '' AS $$
  SELECT regexp_replace(
    regexp_replace(lower(coalesce(n,'')), '(^|\s)(team|gaming|esports?|e-sports|club|gg|cs|cs2|org)(\s|$)', ' ', 'g'),
    '[^a-z0-9]', '', 'g')
$$;

CREATE INDEX IF NOT EXISTS teams_core_name_idx ON public.teams (native_7x.team_core(name));
CREATE INDEX IF NOT EXISTS teams_plain_name_idx ON public.teams (regexp_replace(lower(name),'[^a-z0-9]','','g'));

CREATE OR REPLACE FUNCTION native_7x.cito_team(cito_id text, label text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
  -- Segunda tentativa: mesmo nome sem "Gaming/Esports/Team..." (único, com pelo menos 3 letras).
  IF found_id IS NULL AND length(native_7x.team_core(label))>=3 THEN
    SELECT array_agg(t.id) INTO options FROM public.teams t
      WHERE native_7x.team_core(t.name)=native_7x.team_core(label)
        AND NOT EXISTS (SELECT FROM public.external_ids e WHERE e.source_id='cito' AND e.entity_type='team' AND e.entity_id=t.id);
    IF COALESCE(cardinality(options),0)=1 THEN found_id := options[1]; END IF;
  END IF;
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
$function$;

-- p_rows: partidas da Cito (matches/past). p_insert_after: antes desta data só VINCULA a
-- partidas já existentes (histórico da PandaScore), para não contar o mesmo jogo duas vezes.
CREATE OR REPLACE FUNCTION public.sevenx_import_cito_history(p_rows jsonb, p_insert_after timestamptz)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE r jsonb; mp jsonb;
DECLARE a uuid; b uuid; mid uuid; tour uuid; opts uuid[];
DECLARE starts timestamptz; fmt public.match_format; s1 int; s2 int; need int;
DECLARE old public.matches%ROWTYPE;
DECLARE map_cut timestamptz;
DECLARE n_new int := 0; n_upd int := 0; n_link int := 0; n_skip int := 0; n_maps int := 0;
BEGIN
  IF auth.jwt() ->> 'role' IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Importação exclusiva do backend do 7x' USING ERRCODE='42501';
  END IF;
  IF jsonb_array_length(p_rows)>250 THEN RAISE EXCEPTION 'Lote Cito fora do limite'; END IF;
  PERFORM pg_advisory_xact_lock(71334,1);
  SELECT max(played_at) INTO map_cut FROM public.liquipedia_map_results WHERE source_id<>'cito';
  FOR r IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    IF r->>'status'<>'completed' OR coalesce((r->>'isForfeit')::boolean,false)
       OR r->>'id' !~ '^cs2-match-[0-9]+$' OR r->>'team1Id' !~ '^cs2-team-[0-9]+$' OR r->>'team2Id' !~ '^cs2-team-[0-9]+$'
       OR coalesce(r->>'team1Score','') !~ '^[0-3]$' OR coalesce(r->>'team2Score','') !~ '^[0-3]$'
       OR r->>'bestOf' NOT IN ('1','3','5') OR coalesce(r->>'team1Name','')='' OR coalesce(r->>'team2Name','')='' THEN
      n_skip := n_skip+1; CONTINUE;
    END IF;
    s1 := (r->>'team1Score')::int; s2 := (r->>'team2Score')::int;
    need := ((r->>'bestOf')::int+1)/2;
    IF s1=s2 OR greatest(s1,s2)<>need THEN n_skip := n_skip+1; CONTINUE; END IF;
    fmt := ('BO'||(r->>'bestOf'))::public.match_format;
    starts := (r->>'startsAt')::timestamptz;
    a := native_7x.cito_team(r->>'team1Id', left(r->>'team1Name',80));
    b := native_7x.cito_team(r->>'team2Id', left(r->>'team2Name',80));
    IF a IS NULL OR b IS NULL OR a=b THEN n_skip := n_skip+1; CONTINUE; END IF;

    SELECT e.entity_id INTO mid FROM public.external_ids e WHERE e.source_id='cito' AND e.entity_type='match' AND e.external_id=r->>'id';
    IF mid IS NULL THEN
      SELECT array_agg(m.id) INTO opts FROM public.matches m
        WHERE m.scheduled_at BETWEEN starts-interval '12 hours' AND starts+interval '12 hours'
          AND ((m.team1_id=a AND m.team2_id=b) OR (m.team1_id=b AND m.team2_id=a))
          AND NOT EXISTS (SELECT FROM public.external_ids e WHERE e.source_id='cito' AND e.entity_type='match' AND e.entity_id=m.id);
      IF coalesce(cardinality(opts),0)>1 THEN n_skip := n_skip+1; CONTINUE; END IF;
      mid := opts[1];
    END IF;

    IF mid IS NULL THEN
      IF starts <= p_insert_after THEN n_skip := n_skip+1; CONTINUE; END IF;
      INSERT INTO public.tournaments(name,slug,source_id,source_url,fetched_at)
        VALUES (left(r->>'eventName',200), r->>'eventId','cito','https://citoapi.com/docs/api/cs2/',now())
        ON CONFLICT(slug) DO UPDATE SET fetched_at=EXCLUDED.fetched_at RETURNING id INTO tour;
      INSERT INTO public.matches(team1_id,team2_id,tournament_id,scheduled_at,format,stage,status,team1_score,team2_score,
          winner_team_id,source_id,source_url,fetched_at)
        VALUES (a,b,tour,starts,fmt,left(r->>'stageName',120),'finished',s1,s2,CASE WHEN s1>s2 THEN a ELSE b END,
          'cito','https://citoapi.com/docs/api/cs2/',now()) RETURNING id INTO mid;
      n_new := n_new+1;
    ELSE
      SELECT * INTO old FROM public.matches WHERE id=mid;
      IF NOT ((old.team1_id=a AND old.team2_id=b) OR (old.team1_id=b AND old.team2_id=a)) THEN n_skip := n_skip+1; CONTINUE; END IF;
      IF old.status::text<>'finished' OR old.winner_team_id IS NULL THEN
        UPDATE public.matches m SET status='finished',
          team1_score=CASE WHEN old.team1_id=a THEN s1 ELSE s2 END,
          team2_score=CASE WHEN old.team1_id=a THEN s2 ELSE s1 END,
          winner_team_id=CASE WHEN s1>s2 THEN a ELSE b END, fetched_at=now()
          WHERE m.id=mid;
        n_upd := n_upd+1;
      ELSE
        n_link := n_link+1;
      END IF;
    END IF;
    INSERT INTO public.external_ids(source_id,entity_type,external_id,entity_id,source_url,fetched_at)
      VALUES ('cito','match',r->>'id',mid,'https://citoapi.com/docs/api/cs2/',now())
      ON CONFLICT(source_id,entity_type,external_id) DO NOTHING;

    -- Mapas: só depois do fim da série da Liquipedia (evita duplicar o histórico de mapas).
    IF map_cut IS NULL OR starts > map_cut THEN
      FOR mp IN SELECT value FROM jsonb_array_elements(coalesce(r->'maps','[]'::jsonb)) LOOP
        IF mp->>'status'<>'completed' OR coalesce(mp->>'mapNumber','') !~ '^[1-7]$'
           OR coalesce(mp->>'team1Score','') !~ '^[0-9]{1,2}$' OR coalesce(mp->>'team2Score','') !~ '^[0-9]{1,2}$'
           OR (mp->>'team1Score')=(mp->>'team2Score') OR coalesce(mp->>'mapName','')='' THEN CONTINUE; END IF;
        INSERT INTO public.liquipedia_map_results(page_title,match_key,played_at,team1_name,team2_name,best_of,map_index,
            map_name,score1,score2,revision_id,source_url,parser_version,fetched_at,source_id)
          VALUES ('cito', r->>'id', coalesce((mp->>'startedAt')::timestamptz, starts), left(r->>'team1Name',80), left(r->>'team2Name',80),
            (r->>'bestOf')::int, (mp->>'mapNumber')::int, lower(mp->>'mapName'), (mp->>'team1Score')::int, (mp->>'team2Score')::int,
            coalesce(r->>'lastSyncedAt','cito'), 'https://citoapi.com/docs/api/cs2/', 'cito-history-v1', now(), 'cito')
          ON CONFLICT (page_title,match_key,map_index) DO UPDATE SET score1=EXCLUDED.score1, score2=EXCLUDED.score2,
            map_name=EXCLUDED.map_name, fetched_at=EXCLUDED.fetched_at;
        n_maps := n_maps+1;
      END LOOP;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('new',n_new,'finished',n_upd,'linked',n_link,'skipped',n_skip,'maps',n_maps);
END;
$$;
REVOKE ALL ON FUNCTION public.sevenx_import_cito_history(jsonb,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_import_cito_history(jsonb,timestamptz) TO service_role;
COMMIT;
