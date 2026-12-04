BEGIN;

CREATE TABLE IF NOT EXISTS native_7x.cito_lab_maps (
  cito_id text PRIMARY KEY CHECK (cito_id ~ '^cs2-match-[0-9]{1,16}$'),
  phase text NOT NULL CHECK (phase IN ('upcoming','live','finished','cancelled')),
  veto_status text NOT NULL CHECK (veto_status IN ('complete','pending','unavailable','forfeit_no_veto','unconfirmed')),
  maps jsonb NOT NULL CHECK (jsonb_typeof(maps)='array' AND jsonb_array_length(maps)<=5),
  checked_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE native_7x.cito_lab_maps ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON native_7x.cito_lab_maps FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.sevenx_cito_lab_maps_queue()
RETURNS TABLE(cito_id text,match_id uuid,scheduled_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  WITH candidates AS (
    SELECT s.cito_id,m.id AS match_id,m.scheduled_at,m.status::text AS phase
    FROM native_7x.cito_polymarket_scope s JOIN public.matches m ON m.id=s.match_id
    WHERE m.status IN ('live','upcoming','finished') AND m.scheduled_at BETWEEN now()-interval '24 hours' AND now()+interval '36 hours'
    UNION ALL
    SELECT f.cito_id,NULL::uuid,f.scheduled_at,'upcoming' FROM public.sevenx_cito_future f
    WHERE f.scheduled_at BETWEEN now()-interval '6 hours' AND now()+interval '36 hours'
    UNION ALL
    SELECT z.cito_id,NULL::uuid,z.starts_at,'finished' FROM public.sevenx_cito_match_memory z
    WHERE z.ends_at>=now()-interval '24 hours'
  ), chosen AS (
    SELECT DISTINCT ON (q.cito_id) q.* FROM candidates q
    ORDER BY q.cito_id,(q.match_id IS NOT NULL) DESC,(q.phase='finished') DESC
  )
  SELECT q.cito_id,q.match_id,q.scheduled_at FROM chosen q
  LEFT JOIN native_7x.cito_lab_maps old ON old.cito_id=q.cito_id
  WHERE (SELECT auth.jwt()->>'role')='service_role' AND (
    old.cito_id IS NULL OR old.checked_at < now()-CASE
      WHEN q.phase='finished' AND old.phase<>'finished' THEN interval '1 minute'
      WHEN old.phase IN ('finished','cancelled') AND old.veto_status IN ('complete','forfeit_no_veto') THEN interval '30 days'
      WHEN old.phase IN ('finished','cancelled') THEN interval '1 hour'
      WHEN q.phase='live' OR old.phase='live' THEN interval '2 minutes'
      WHEN q.scheduled_at<=now()+interval '90 minutes' THEN interval '5 minutes'
      ELSE interval '4 hours' END)
  ORDER BY CASE WHEN q.phase='live' OR old.phase='live' THEN 0
    WHEN q.phase='upcoming' AND q.scheduled_at BETWEEN now()-interval '45 minutes' AND now()+interval '90 minutes' THEN 1
    WHEN q.phase='finished' THEN 2 ELSE 3 END,old.checked_at NULLS FIRST,q.scheduled_at DESC
  LIMIT 16;
$$;
REVOKE ALL ON FUNCTION public.sevenx_cito_lab_maps_queue() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_cito_lab_maps_queue() TO service_role;

CREATE OR REPLACE FUNCTION public.sevenx_save_cito_lab_maps(p_match text,p_phase text,p_status text,p_maps jsonb,p_veto jsonb DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE local_match uuid;
BEGIN
  IF (SELECT auth.jwt()->>'role') IS DISTINCT FROM 'service_role'
    OR p_match IS NULL OR p_match !~ '^cs2-match-[0-9]{1,16}$'
    OR jsonb_typeof(p_maps) IS DISTINCT FROM 'array' OR jsonb_array_length(p_maps)>5 THEN RETURN false; END IF;
  SELECT s.match_id INTO local_match FROM native_7x.cito_polymarket_scope s WHERE s.cito_id=p_match;
  IF p_status='complete' THEN
    IF jsonb_typeof(p_veto) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
    INSERT INTO public.cito_series_vetoes(cito_match_id,match_id,best_of,cito_team1_id,cito_team2_id,series_status,
      steps,veto_hash,provider_announced_at,source_url)
    VALUES(p_match,local_match,(p_veto->>'bestOf')::smallint,p_veto->>'team1',p_veto->>'team2',p_phase,p_veto->'steps',
      p_veto->>'hash',(p_veto->>'announcedAt')::timestamptz,'https://api.citoapi.com/api/v1/cs2/matches/'||p_match||'/veto')
    ON CONFLICT (cito_match_id,veto_hash) DO NOTHING;
  END IF;
  INSERT INTO native_7x.cito_lab_maps AS old(cito_id,phase,veto_status,maps)
  VALUES(p_match,p_phase,p_status,p_maps)
  ON CONFLICT(cito_id) DO UPDATE SET phase=EXCLUDED.phase,checked_at=now(),
    veto_status=CASE WHEN old.veto_status='complete' THEN 'complete' ELSE EXCLUDED.veto_status END,
    maps=CASE WHEN EXCLUDED.maps='[]'::jsonb THEN old.maps ELSE EXCLUDED.maps END
  WHERE old.phase NOT IN ('finished','cancelled') OR EXCLUDED.phase IN ('finished','cancelled');
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.sevenx_save_cito_lab_maps(text,text,text,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_save_cito_lab_maps(text,text,text,jsonb,jsonb) TO service_role;

DROP FUNCTION IF EXISTS public.sevenx_bot_app_feed(text,uuid);
DROP FUNCTION IF EXISTS native_7x.bot_app_feed(text,uuid);
CREATE OR REPLACE FUNCTION native_7x.bot_app_feed(p_mode text,p_fixture uuid)
RETURNS TABLE(id uuid,observed_at timestamptz,mode text,team1 text,team2 text,category text,reason text,logo1 text,logo2 text,
  context jsonb,bank_position jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM native_7x.enforce_approval();
  IF p_mode IS NOT NULL AND p_mode NOT IN ('pre_match','live','fix') THEN RETURN; END IF;
  RETURN QUERY WITH positions AS MATERIALIZED (
    SELECT DISTINCT ON (v->>'match_id') v->>'match_id' AS fixture,v AS payload
    FROM public.shared_cache c CROSS JOIN LATERAL jsonb_array_elements(c.payload) v
    WHERE c.key='7x-native:bot-dashboard:v1' AND v->>'match_id' IS NOT NULL
    ORDER BY v->>'match_id',coalesce(v->>'closed_at',v->>'opened_at') DESC NULLS LAST
  )
  SELECT d.match_id,d.observed_at,d.mode,a.name,b.name,d.category,
    coalesce(explanations.text,'Aguardando dados suficientes para esta análise.'),la.file_name,lb.file_name,
    jsonb_strip_nulls(jsonb_build_object('event',coalesce(d.details->>'event',t.name),'stage',coalesce(d.details->>'stage',m.stage),
      'format',m.format,'status',m.status,'model',d.details->>'model')),
    p.payload
  FROM (
    SELECT DISTINCT ON (r.match_id,r.mode) r.* FROM public.sevenx_bot_decisions r
    WHERE (p_mode IS NULL OR r.mode=p_mode) AND (p_fixture IS NULL OR r.match_id=p_fixture)
    ORDER BY r.match_id,r.mode,r.observed_at DESC,r.bucket DESC
  ) d JOIN public.teams a ON a.id=d.team1_id JOIN public.teams b ON b.id=d.team2_id
  JOIN public.matches m ON m.id=d.match_id
  LEFT JOIN public.tournaments t ON t.id=m.tournament_id
  LEFT JOIN positions p ON p.fixture=d.match_id::text
  LEFT JOIN native_7x.cito_team_art la ON la.team_id=d.team1_id
  LEFT JOIN native_7x.cito_team_art lb ON lb.team_id=d.team2_id
  LEFT JOIN LATERAL (
    SELECT string_agg(e->>'description',E'\n' ORDER BY ord) text
    FROM jsonb_array_elements(coalesce(d.details->'evidence','[]'::jsonb)) WITH ORDINALITY AS item(e,ord)
  ) explanations ON true
  ORDER BY (p.payload IS NOT NULL) DESC,d.observed_at DESC,d.match_id,d.mode LIMIT 150;
END;
$$;
REVOKE ALL ON FUNCTION native_7x.bot_app_feed(text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION native_7x.bot_app_feed(text,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.sevenx_bot_app_feed(p_mode text DEFAULT NULL,p_fixture uuid DEFAULT NULL)
RETURNS TABLE(id uuid,observed_at timestamptz,mode text,team1 text,team2 text,category text,reason text,logo1 text,logo2 text,
  context jsonb,bank_position jsonb)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$ SELECT * FROM native_7x.bot_app_feed(p_mode,p_fixture) $$;
REVOKE ALL ON FUNCTION public.sevenx_bot_app_feed(text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_bot_app_feed(text,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION native_7x.bot_similar_wallets()
RETURNS TABLE(address text,name text,score integer,shared_markets integer,reason text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM native_7x.enforce_approval();
  RETURN QUERY
  SELECT c->>'address',coalesce(nullif(c->>'name',''),'Carteira sem nome'),(c->>'score')::integer,
    (c->>'sharedMarkets')::integer,coalesce(notes.text,'Perfil semelhante em mercados acompanhados.')
  FROM (SELECT payload FROM public.shared_cache WHERE key LIKE 'elite-candidates-v2:%'
    AND computed_at>=now()-interval '14 days' ORDER BY computed_at DESC LIMIT 1) cache
  CROSS JOIN LATERAL jsonb_array_elements(coalesce(cache.payload->'candidates','[]'::jsonb)) c
  LEFT JOIN LATERAL (SELECT string_agg(value,E'\n') text FROM jsonb_array_elements_text(
    CASE WHEN jsonb_typeof(c->'reasons')='array' THEN c->'reasons' ELSE '[]'::jsonb END)) notes ON true
  WHERE c->>'address' ~* '^0x[0-9a-f]{40}$' AND c->>'score' ~ '^[0-9]{1,3}$' AND c->>'sharedMarkets' ~ '^[0-9]{1,8}$'
    AND NOT EXISTS(SELECT FROM public.elite_wallets e WHERE lower(e.address)=lower(c->>'address'))
  ORDER BY (c->>'score')::integer DESC,c->>'address' LIMIT 60;
END;
$$;
REVOKE ALL ON FUNCTION native_7x.bot_similar_wallets() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION native_7x.bot_similar_wallets() TO authenticated;
CREATE OR REPLACE FUNCTION public.sevenx_bot_similar_wallets()
RETURNS TABLE(address text,name text,score integer,shared_markets integer,reason text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$ SELECT * FROM native_7x.bot_similar_wallets() $$;
REVOKE ALL ON FUNCTION public.sevenx_bot_similar_wallets() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_bot_similar_wallets() TO authenticated;

CREATE OR REPLACE FUNCTION native_7x.bot_add_elite(p_address text,p_note text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM native_7x.enforce_approval();
  IF lower(trim(coalesce(p_address,''))) !~ '^0x[0-9a-f]{40}$' OR length(coalesce(p_note,''))>140 THEN
    RAISE EXCEPTION 'Endereço de carteira inválido' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.elite_wallets(address,note,marked_by)
  VALUES(lower(trim(p_address)),trim(coalesce(p_note,'')),auth.uid()) ON CONFLICT DO NOTHING;
  IF FOUND THEN PERFORM pg_notify('sevenx_native_change','elite_wallets'); RETURN true; END IF;
  RETURN false;
END;
$$;
REVOKE ALL ON FUNCTION native_7x.bot_add_elite(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION native_7x.bot_add_elite(text,text) TO authenticated;
CREATE OR REPLACE FUNCTION public.sevenx_bot_add_elite(p_address text,p_note text DEFAULT '')
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT native_7x.bot_add_elite(p_address,p_note) $$;
REVOKE ALL ON FUNCTION public.sevenx_bot_add_elite(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_bot_add_elite(text,text) TO authenticated;

CREATE OR REPLACE TRIGGER sevenx_native_event AFTER INSERT ON public.sevenx_bot_decisions
  FOR EACH STATEMENT EXECUTE FUNCTION native_7x.publish_change();

CREATE OR REPLACE FUNCTION native_7x.sync_bot_notifications(p_entries jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  WITH events AS (
    SELECT r.id,r.fixture,r.market,r.pick,r.odds,r.phase,r.profit,r.opened_at AS event_at,'entry' AS event
    FROM jsonb_to_recordset(p_entries) r(id text,fixture text,market text,pick text,odds numeric,phase text,
      profit numeric,opened_at timestamptz,closed_at timestamptz,state text)
    WHERE r.opened_at>=now()-interval '3 days'
    UNION ALL
    SELECT r.id,r.fixture,r.market,r.pick,r.odds,r.phase,r.profit,r.closed_at,r.state
    FROM jsonb_to_recordset(p_entries) r(id text,fixture text,market text,pick text,odds numeric,phase text,
      profit numeric,opened_at timestamptz,closed_at timestamptz,state text)
    WHERE r.closed_at>=now()-interval '3 days' AND r.state IN ('sell','win','loss','void')
  )
  INSERT INTO public.notifications(user_id,kind,title,body,link,dedupe_key,created_at)
  SELECT a.user_id,'system',left('7x · '||CASE e.event
    WHEN 'entry' THEN CASE WHEN e.phase='live' THEN 'Entrada ao vivo' ELSE 'Entrada pré-match' END
    WHEN 'sell' THEN 'Venda' WHEN 'win' THEN 'Vitória' WHEN 'loss' THEN 'Perda' ELSE 'Mercado anulado' END
    ||' · '||coalesce(e.pick,'7x'),120),
    left(concat_ws(E'\n',e.fixture,e.market||' → '||e.pick||' · odd '||to_char(e.odds,'FM999990.00'),
      CASE WHEN e.event='entry' THEN 'Entrada simulada · stake US$ 20,00'
        ELSE 'Resultado simulado: US$ '||to_char(e.profit,'FM999990.00') END),400),
    NULL,'sevenx-bank:'||e.id||':'||e.event,e.event_at
  FROM events e CROSS JOIN public.account_approvals a JOIN public.profiles p ON p.id=a.user_id
  WHERE (SELECT auth.jwt()->>'role')='service_role' AND a.status='approved'
    AND e.id~'^[a-zA-Z0-9_-]{1,36}$' AND e.event_at<=now()
  ON CONFLICT (user_id,dedupe_key) DO NOTHING;
$$;
REVOKE ALL ON FUNCTION native_7x.sync_bot_notifications(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION native_7x.sync_bot_notifications(jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.sevenx_bot_save_dashboard(p_entries jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
  IF (SELECT auth.jwt()->>'role') IS DISTINCT FROM 'service_role' OR jsonb_typeof(p_entries)<>'array' OR jsonb_array_length(p_entries)>1000 THEN RETURN false; END IF;
  INSERT INTO public.shared_cache AS c(key,payload,computed_at) VALUES('7x-native:bot-dashboard:v1',p_entries,now())
  ON CONFLICT(key) DO UPDATE SET payload=EXCLUDED.payload,computed_at=EXCLUDED.computed_at WHERE c.payload IS DISTINCT FROM EXCLUDED.payload;
  PERFORM native_7x.sync_bot_notifications(p_entries);
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.sevenx_bot_save_dashboard(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_bot_save_dashboard(jsonb) TO service_role;

CREATE OR REPLACE FUNCTION native_7x.bot_dashboard()
RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM native_7x.enforce_approval();
  RETURN QUERY SELECT v || jsonb_build_object('team1',ta.name,'team2',tb.name,'logo1',la.file_name,'logo2',lb.file_name,
    'reason',replace(v->>'reason','Simulação experimental · referência de modelo em avaliação.',
      'Entrada simulada · modelo usado na análise.'))
  FROM public.shared_cache c CROSS JOIN LATERAL jsonb_array_elements(c.payload) v
  LEFT JOIN public.matches m ON m.id=CASE WHEN v->>'match_id' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    THEN (v->>'match_id')::uuid END
  LEFT JOIN public.teams ta ON ta.id=m.team1_id LEFT JOIN public.teams tb ON tb.id=m.team2_id
  LEFT JOIN native_7x.cito_team_art la ON la.team_id=m.team1_id LEFT JOIN native_7x.cito_team_art lb ON lb.team_id=m.team2_id
  WHERE c.key='7x-native:bot-dashboard:v1';
END;
$$;
REVOKE ALL ON FUNCTION native_7x.bot_dashboard() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION native_7x.bot_dashboard() TO authenticated;
CREATE OR REPLACE FUNCTION public.sevenx_bot_dashboard()
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$ SELECT * FROM native_7x.bot_dashboard() $$;
REVOKE ALL ON FUNCTION public.sevenx_bot_dashboard() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_bot_dashboard() TO authenticated;

CREATE OR REPLACE FUNCTION native_7x.bot_result_matches(p_market boolean)
RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM native_7x.enforce_approval();
  RETURN QUERY
  SELECT jsonb_build_object('id',m.id,'team1',a.name,'team2',b.name,'score1',m.team1_score,'score2',m.team2_score,
    'logo1',logo_a.file_name,'logo2',logo_b.file_name,'tournament',t.name,'format',m.format,'status',m.status,
    'at',coalesce(ending.ended_at,m.scheduled_at),'market_count',coalesce(jsonb_array_length(s.poly_books),0),
    'reason',explanation.notes,'category',last.category,
    'odds1',CASE WHEN book.market_status='open' THEN book.team1_odds END,
    'odds2',CASE WHEN book.market_status='open' THEN book.team2_odds END)
  FROM public.matches m JOIN public.teams a ON a.id=m.team1_id JOIN public.teams b ON b.id=m.team2_id
  LEFT JOIN public.tournaments t ON t.id=m.tournament_id
  LEFT JOIN native_7x.cito_team_art logo_a ON logo_a.team_id=m.team1_id
  LEFT JOIN native_7x.cito_team_art logo_b ON logo_b.team_id=m.team2_id
  LEFT JOIN native_7x.cito_polymarket_scope s ON s.match_id=m.id
  LEFT JOIN native_7x.cito_live_odds book ON book.match_id=m.id AND book.market='h2h' AND book.provider='polymarket'
    AND book.source_at>=now()-interval '5 minutes' AND m.status IN ('live','upcoming') AND p_market
  LEFT JOIN LATERAL (SELECT max(z.ends_at) ended_at FROM public.cito_webhook_events z
    WHERE z.linked_match_id=m.id AND z.event='cs2.match.completed' AND NOT coalesce(z.is_test,false)) ending ON m.status='finished'
  LEFT JOIN LATERAL (SELECT r.category,r.details FROM public.sevenx_bot_decisions r WHERE r.match_id=m.id
    ORDER BY r.observed_at DESC,(r.mode='fix') DESC LIMIT 1) last ON true
  LEFT JOIN LATERAL (SELECT string_agg(e->>'description',E'\n' ORDER BY ord) notes
    FROM jsonb_array_elements(coalesce(last.details->'evidence','[]'::jsonb)) WITH ORDINALITY j(e,ord)) explanation ON true
  WHERE m.source_id='cito' AND ((p_market IS TRUE AND s.match_id IS NOT NULL AND m.status IN ('live','upcoming','finished')
       AND m.scheduled_at>=now()-interval '24 hours' AND m.scheduled_at<=now()+interval '36 hours')
    OR (p_market IS FALSE AND m.status='finished' AND
      (coalesce(ending.ended_at,m.scheduled_at) AT TIME ZONE 'America/Sao_Paulo')::date=(now() AT TIME ZONE 'America/Sao_Paulo')::date))
  ORDER BY (m.status='live') DESC,(m.status='upcoming') DESC,
    CASE WHEN m.status='upcoming' THEN m.scheduled_at END ASC NULLS LAST,coalesce(ending.ended_at,m.scheduled_at) DESC LIMIT 250;
  IF p_market IS FALSE THEN
    RETURN QUERY SELECT jsonb_build_object('id',NULL,'team1',r.fact->>'team1Name','team2',r.fact->>'team2Name',
      'score1',r.fact->'score1','score2',r.fact->'score2','logo1',NULL,'logo2',NULL,'tournament',r.fact->>'eventName',
      'format','BO'||coalesce(r.fact->>'format',''),'status','finished','at',r.ends_at,'market_count',0,
      'reason',concat('Resultado CitoAPI. ',nullif(r.fact->>'stageName',''),E'\n',
        coalesce((SELECT string_agg(concat(m->>'map',': ',m->>'score1','–',m->>'score2'),E'\n') FROM jsonb_array_elements(r.maps) m),'')))
    FROM public.sevenx_cito_match_memory r
    WHERE (r.ends_at AT TIME ZONE 'America/Sao_Paulo')::date=(now() AT TIME ZONE 'America/Sao_Paulo')::date
      AND NOT EXISTS(SELECT FROM native_7x.cito_polymarket_scope s WHERE s.cito_id=r.cito_id)
    ORDER BY r.ends_at DESC LIMIT 250;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION native_7x.bot_result_matches(boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION native_7x.bot_result_matches(boolean) TO authenticated;
CREATE OR REPLACE FUNCTION public.sevenx_bot_result_matches(p_market boolean DEFAULT false)
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$ SELECT * FROM native_7x.bot_result_matches(p_market) $$;
REVOKE ALL ON FUNCTION public.sevenx_bot_result_matches(boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_bot_result_matches(boolean) TO authenticated;

CREATE OR REPLACE FUNCTION native_7x.bot_lab_board()
RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM native_7x.enforce_approval();
  RETURN QUERY SELECT * FROM native_7x.bot_result_matches(true);
  RETURN QUERY SELECT jsonb_build_object('id',md5('7x-cito:'||f.cito_id)::uuid,'team1',f.fact->>'team1Name',
    'team2',f.fact->>'team2Name','tournament',f.fact->>'eventName','status',coalesce(lm.phase,'upcoming'),
    'format','BO'||coalesce(f.fact->>'format',''),'at',f.scheduled_at,'market_count',0,'category','sem_mercado')
  FROM public.sevenx_cito_future f LEFT JOIN native_7x.cito_lab_maps lm ON lm.cito_id=f.cito_id
  WHERE f.scheduled_at BETWEEN now()-interval '6 hours' AND now()+interval '36 hours'
    AND (lm.phase='live' OR (coalesce(lm.phase,'upcoming')='upcoming' AND f.scheduled_at>now()))
    AND NOT EXISTS(SELECT FROM native_7x.cito_polymarket_scope s WHERE s.cito_id=f.cito_id)
  ORDER BY (lm.phase='live') DESC NULLS LAST,f.scheduled_at,f.cito_id LIMIT 150;
  RETURN QUERY SELECT jsonb_build_object('id',md5('7x-cito:'||r.cito_id)::uuid,'team1',r.fact->>'team1Name',
    'team2',r.fact->>'team2Name','tournament',r.fact->>'eventName','status','finished','format','BO'||coalesce(r.fact->>'format',''),
    'at',r.ends_at,'market_count',0,'category','sem_mercado')
  FROM public.sevenx_cito_match_memory r
  WHERE r.ends_at>=now()-interval '24 hours'
    AND NOT EXISTS(SELECT FROM native_7x.cito_polymarket_scope s WHERE s.cito_id=r.cito_id)
  ORDER BY r.ends_at DESC LIMIT 150;
END;
$$;
REVOKE ALL ON FUNCTION native_7x.bot_lab_board() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION native_7x.bot_lab_board() TO authenticated;
CREATE OR REPLACE FUNCTION public.sevenx_bot_lab_board()
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$ SELECT * FROM native_7x.bot_lab_board() $$;
REVOKE ALL ON FUNCTION public.sevenx_bot_lab_board() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_bot_lab_board() TO authenticated;

CREATE OR REPLACE FUNCTION native_7x.bot_lab(p_fixture uuid)
RETURNS setof jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM native_7x.enforce_approval();
  RETURN QUERY SELECT jsonb_build_object('id',m.id,'team1',a.name,'team2',b.name,'tournament',t.name,'stage',m.stage,
    'format',m.format,'status',m.status,'score1',m.team1_score,'score2',m.team2_score,'logo1',la.file_name,'logo2',lb.file_name,
    'market',s.condition_id,'fix',fix.payload,'telemetry',lc.context->'cito','prices',lc.context->'polymarket',
    'odds1',CASE WHEN book.market_status='open' THEN book.team1_odds END,
    'odds2',CASE WHEN book.market_status='open' THEN book.team2_odds END,
    'veto',veto.steps,'veto_status',lm.veto_status,'series_maps',lm.maps,
    'wallets',wallets.payload,'wallet_flags',wallets.flags,'series_flow',wallets.flow,
    'players',lineup.payload,'history',decisions.payload)
  FROM public.matches m JOIN public.teams a ON a.id=m.team1_id JOIN public.teams b ON b.id=m.team2_id
  LEFT JOIN public.tournaments t ON t.id=m.tournament_id
  LEFT JOIN native_7x.cito_team_art la ON la.team_id=m.team1_id LEFT JOIN native_7x.cito_team_art lb ON lb.team_id=m.team2_id
  LEFT JOIN native_7x.cito_polymarket_scope s ON s.match_id=m.id
  LEFT JOIN native_7x.cito_lab_maps lm ON lm.cito_id=s.cito_id
  LEFT JOIN LATERAL (SELECT q->>CASE WHEN s.provider_swapped THEN 'token2' ELSE 'token1' END AS token1,
    q->>CASE WHEN s.provider_swapped THEN 'token1' ELSE 'token2' END AS token2
    FROM jsonb_array_elements(s.poly_books) q WHERE q->>'market'='h2h' AND q->>'condition'=s.condition_id LIMIT 1) series ON true
  LEFT JOIN native_7x.bot_live_context lc ON lc.match_id=m.id
  LEFT JOIN native_7x.cito_live_odds book ON book.match_id=m.id AND book.market='h2h' AND book.provider='polymarket'
    AND book.source_at>=now()-interval '5 minutes' AND m.status IN ('live','upcoming')
  LEFT JOIN LATERAL (
    SELECT coalesce(jsonb_agg(jsonb_build_object('key','carteira_contexto','points',0,'text',r->>'description')),'[]'::jsonb) rows
    FROM (SELECT r FROM jsonb_array_elements(native_7x.fix_wallet_context_summary(m.id,now())) r LIMIT 2) context
  ) context_lines ON true
  LEFT JOIN LATERAL (SELECT jsonb_build_object('score',z.score,'level',z.level,
    'reasons',context_lines.rows||coalesce(z.reasons,'[]'::jsonb),'volume',z.total_usd,'at',z.as_of) payload
    FROM public.fix_snapshots z WHERE z.match_id=m.id ORDER BY z.as_of DESC LIMIT 1) fix ON true
  LEFT JOIN LATERAL (SELECT z.steps FROM public.cito_series_vetoes z WHERE (z.match_id=m.id OR z.cito_match_id=s.cito_id) AND z.known_at<=now()
    ORDER BY z.known_at DESC LIMIT 1) veto ON true
  LEFT JOIN LATERAL (
    WITH fills AS MATERIALIZED (SELECT * FROM native_7x.wallet_market_activity(m.id)),
    recent AS (
      SELECT p.event_at AS at,p.address,p.alias,p.outcome,p.side,p.price,p.value_usd,p.market,p.onchain,
        EXISTS(SELECT FROM public.elite_wallets e WHERE e.address=p.address) AS elite,
        EXISTS(SELECT FROM public.suspicious_wallets z WHERE z.address=p.address) AS marked,
        (SELECT e.reasons FROM public.wallet_match_events e WHERE e.match_id=m.id AND e.wallet=p.address
          AND e.event_at>=now()-interval '6 hours' ORDER BY e.event_at DESC LIMIT 1) AS tags,
        (SELECT z.anomaly_type FROM public.trade_anomalies z WHERE z.wallet_id=p.wallet_id
          AND z.condition_id=p.condition_id AND z.detected_at>=now()-interval '6 hours' AND NOT z.resolved
          ORDER BY z.detected_at DESC LIMIT 1) AS anomaly
      FROM (SELECT f.* FROM fills f ORDER BY f.event_at DESC,f.address,f.condition_id LIMIT 35) p
    )
    SELECT (SELECT jsonb_agg(to_jsonb(r) ORDER BY r.at DESC) FROM recent r) AS payload,
      (SELECT jsonb_agg(to_jsonb(e) ORDER BY e.at DESC) FROM (
        SELECT z.event_at AS at,z.wallet AS address,z.team AS outcome,z.market,z.usd AS value_usd,z.reasons AS tags,z.kind
        FROM public.wallet_match_events z WHERE z.match_id=m.id AND z.event_at>=now()-interval '6 hours'
        ORDER BY z.event_at DESC LIMIT 18) e) AS flags,
      (SELECT jsonb_build_object('side1',coalesce(sum(f.value_usd) FILTER(WHERE f.token_id=series.token1),0),
        'side2',coalesce(sum(f.value_usd) FILTER(WHERE f.token_id=series.token2),0),
        'count',count(*),'wallets',count(DISTINCT f.address),'latest',max(f.event_at),
        'mapped',count(*) FILTER(WHERE f.token_id IN(series.token1,series.token2)))
       FROM fills f WHERE f.condition_id=s.condition_id AND f.side='BUY') AS flow
  ) wallets ON true
  LEFT JOIN LATERAL (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.map_number,p.cito_team_id,p.cito_player_id) payload FROM (
    SELECT r.map_number,r.map_name,r.cito_team_id,r.cito_player_id,r.kills,r.deaths,r.assists,r.rating
    FROM public.cito_map_player_stats r WHERE r.match_id=m.id AND r.fetched_at<=now()
    ORDER BY r.map_number DESC,r.cito_team_id,r.cito_player_id LIMIT 60
  ) p) lineup ON true
  LEFT JOIN LATERAL (SELECT jsonb_agg(to_jsonb(d) ORDER BY d.observed_at DESC) payload FROM (
    SELECT x.mode,x.category,x.observed_at,x.details FROM public.sevenx_bot_decisions x WHERE x.match_id=m.id
    ORDER BY x.observed_at DESC,x.mode LIMIT 24
  ) d) decisions ON true
  WHERE m.id=p_fixture;
  IF NOT FOUND THEN
    RETURN QUERY SELECT jsonb_build_object('id',p_fixture,'team1',f.fact->>'team1Name','team2',f.fact->>'team2Name',
      'tournament',f.fact->>'eventName','stage',f.fact->>'stageName','format','BO'||coalesce(f.fact->>'format',''),
      'status',coalesce(lm.phase,'upcoming'),'veto',veto.steps,'veto_status',lm.veto_status,'series_maps',lm.maps,
      'history',jsonb_build_array(jsonb_build_object('mode','pre_match','category','sem_mercado',
        'observed_at',f.observed_at,'details',jsonb_build_object('evidence',jsonb_build_array(jsonb_build_object('description',
        CASE WHEN f.prior IS NULL THEN 'Agenda CitoAPI registrada. Memória de times ainda insuficiente.' ELSE
        concat('Forma recente registrada antes do início. Estimativa inicial, time 1: ',round(f.prior*100,1),'%. Sem mercado verificado.') END))))))
    FROM public.sevenx_cito_future f LEFT JOIN native_7x.cito_lab_maps lm ON lm.cito_id=f.cito_id
    LEFT JOIN LATERAL (SELECT z.steps FROM public.cito_series_vetoes z WHERE z.cito_match_id=f.cito_id ORDER BY z.known_at DESC LIMIT 1) veto ON true
    WHERE md5('7x-cito:'||f.cito_id)::uuid=p_fixture
      AND NOT EXISTS(SELECT FROM public.sevenx_cito_match_memory r WHERE r.cito_id=f.cito_id);
  END IF;
  IF NOT FOUND THEN
    RETURN QUERY SELECT jsonb_build_object('id',p_fixture,'team1',r.fact->>'team1Name','team2',r.fact->>'team2Name',
      'tournament',r.fact->>'eventName','stage',r.fact->>'stageName','format','BO'||coalesce(r.fact->>'format',''),
      'status','finished','score1',r.fact->'score1','score2',r.fact->'score2',
      'veto',veto.steps,'veto_status',lm.veto_status,'series_maps',coalesce(nullif(lm.maps,'[]'::jsonb),r.maps))
    FROM public.sevenx_cito_match_memory r LEFT JOIN native_7x.cito_lab_maps lm ON lm.cito_id=r.cito_id
    LEFT JOIN LATERAL (SELECT z.steps FROM public.cito_series_vetoes z WHERE z.cito_match_id=r.cito_id ORDER BY z.known_at DESC LIMIT 1) veto ON true
    WHERE md5('7x-cito:'||r.cito_id)::uuid=p_fixture;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION native_7x.bot_lab(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION native_7x.bot_lab(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.sevenx_bot_lab(p_fixture uuid)
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$ SELECT * FROM native_7x.bot_lab(p_fixture) $$;
REVOKE ALL ON FUNCTION public.sevenx_bot_lab(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_bot_lab(uuid) TO authenticated;

NOTIFY pgrst,'reload schema';
COMMIT;
