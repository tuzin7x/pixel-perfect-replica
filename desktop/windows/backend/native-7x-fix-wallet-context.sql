BEGIN;

CREATE TABLE IF NOT EXISTS native_7x.fix_player_context (
  match_id uuid NOT NULL REFERENCES native_7x.cito_polymarket_scope(match_id),
  captured_at timestamptz NOT NULL,
  known_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  map_name text NOT NULL,
  round_number integer NOT NULL,
  alive_a integer NOT NULL,alive_b integer NOT NULL,
  cash_a integer,cash_b integer,
  bomb boolean,
  PRIMARY KEY(match_id,captured_at)
);
REVOKE ALL ON native_7x.fix_player_context FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX IF NOT EXISTS sevenx_wallet_watch_by_match ON public.wallet_match_events(match_id,event_at DESC);

CREATE OR REPLACE FUNCTION native_7x.fix_record_player_context()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE prior native_7x.fix_player_context%ROWTYPE;
DECLARE info record;
BEGIN
  IF NEW.captured_at>clock_timestamp() OR NEW.captured_at<now()-interval '40 seconds' THEN RETURN NEW; END IF;
  SELECT p.* INTO prior FROM native_7x.fix_player_context p WHERE p.match_id=NEW.match_id ORDER BY p.captured_at DESC LIMIT 1;
  SELECT p.a,p.b,p.cash_a,p.cash_b,s.bomb_planted INTO info
  FROM public.matches m JOIN native_7x.cito_live_state s ON s.match_id=m.id AND s.map_name=NEW.map_name AND s.current_round=NEW.current_round
  CROSS JOIN LATERAL (
    SELECT count(*) FILTER(WHERE x->>'alive'='true' AND id.entity_id=m.team1_id) a,
      count(*) FILTER(WHERE x->>'alive'='true' AND id.entity_id=m.team2_id) b,
      count(*) FILTER(WHERE x->>'alive' IN ('true','false') AND id.entity_id=m.team1_id) coverage_a,
      count(*) FILTER(WHERE x->>'alive' IN ('true','false') AND id.entity_id=m.team2_id) coverage_b,
      CASE WHEN count(*) FILTER(WHERE id.entity_id=m.team1_id AND x->>'money' ~ '^[0-9]{1,5}$')=5
        THEN sum((x->>'money')::integer) FILTER(WHERE id.entity_id=m.team1_id) END cash_a,
      CASE WHEN count(*) FILTER(WHERE id.entity_id=m.team2_id AND x->>'money' ~ '^[0-9]{1,5}$')=5
        THEN sum((x->>'money')::integer) FILTER(WHERE id.entity_id=m.team2_id) END cash_b
    FROM jsonb_array_elements(NEW.players) x JOIN public.external_ids id
      ON id.external_id=x->>'team_id' AND id.source_id='cito' AND id.entity_type='team'
      AND id.entity_id IN(m.team1_id,m.team2_id)
  ) p WHERE m.id=NEW.match_id AND m.status='live' AND p.coverage_a=5 AND p.coverage_b=5
   AND abs(extract(epoch FROM (s.captured_at-NEW.captured_at)))<=12;
  IF NOT FOUND THEN RETURN NEW; END IF;
  IF NOT (prior.captured_at IS NULL OR NEW.captured_at>=prior.captured_at+interval '10 seconds'
     OR (NEW.map_name,NEW.current_round,info.a,info.b,info.bomb_planted)
        IS DISTINCT FROM(prior.map_name,prior.round_number,prior.alive_a,prior.alive_b,prior.bomb)) THEN RETURN NEW; END IF;
  INSERT INTO native_7x.fix_player_context
    (match_id,captured_at,map_name,round_number,alive_a,alive_b,cash_a,cash_b,bomb)
  VALUES (NEW.match_id,NEW.captured_at,NEW.map_name,NEW.current_round,info.a,info.b,info.cash_a,info.cash_b,info.bomb_planted)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION native_7x.fix_record_player_context() FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE TRIGGER sevenx_fix_player_context AFTER INSERT OR UPDATE ON native_7x.cito_live_players
  FOR EACH ROW EXECUTE FUNCTION native_7x.fix_record_player_context();

CREATE OR REPLACE FUNCTION native_7x.fix_wallet_game_context(p_id uuid,p_at timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
  WITH fixture AS (
    SELECT m.id,m.scheduled_at,scope.cito_id,m.team1_id,m.team2_id,
      (SELECT min(h.captured_at) FROM native_7x.fix_cito_score h WHERE h.match_id=m.id) first_live
    FROM public.matches m JOIN native_7x.cito_polymarket_scope scope ON scope.match_id=m.id WHERE m.id=p_id
  ), buys AS (
    SELECT e.*,CASE
      WHEN f.first_live IS NOT NULL AND e.event_at>=f.first_live THEN 'live'
      WHEN e.event_at<f.scheduled_at THEN 'pre_match' ELSE 'fase_incerta' END phase,f.scheduled_at,f.cito_id,f.team1_id,f.team2_id
    FROM public.wallet_match_events e CROSS JOIN fixture f
    WHERE e.match_id=p_id AND e.kind IN('entrou','aumentou') AND e.side IN('A','B')
      AND e.event_at BETWEEN p_at-interval '6 hours' AND p_at AND e.detected_at<=p_at
      AND e.reasons && ARRAY['marcada','reincidente','insider','candidata_elite','seguida']::text[]
    ORDER BY e.event_at DESC,e.id DESC LIMIT 10
  ), review AS (
    SELECT b.*,
      before_score.captured_at before_at,before_score.rounds_a before_a,before_score.rounds_b before_b,before_score.map_number before_map,
      change.captured_at change_at,change.rounds_a after_a,change.rounds_b after_b,
      before_players.alive_a,before_players.alive_b,before_players.cash_a,before_players.cash_b,before_players.bomb,
      after_players.captured_at player_change_at,after_players.alive_a after_alive_a,after_players.alive_b after_alive_b,
      after_players.bomb after_bomb,after_players.cash_a after_cash_a,after_players.cash_b after_cash_b,
      veto.before_veto,veto.after_veto,roster.changes,coverage.until_at
    FROM buys b
    LEFT JOIN LATERAL (
      SELECT s.* FROM native_7x.fix_cito_score s WHERE s.match_id=p_id AND b.phase='live'
        AND s.captured_at BETWEEN b.event_at-interval '45 seconds' AND b.event_at AND s.known_at<=b.event_at
      ORDER BY s.captured_at DESC LIMIT 1
    ) before_score ON true
    LEFT JOIN LATERAL (
      SELECT max(s.captured_at) until_at FROM native_7x.fix_cito_score s WHERE s.match_id=p_id
        AND s.captured_at BETWEEN b.event_at AND least(p_at,b.event_at+interval '2 minutes') AND s.known_at<=p_at
    ) coverage ON b.phase='live'
    LEFT JOIN LATERAL (
      SELECT s.* FROM native_7x.fix_cito_score s WHERE s.match_id=p_id AND s.map_number=before_score.map_number
        AND s.captured_at>b.event_at AND s.captured_at<=least(p_at,b.event_at+interval '2 minutes') AND s.known_at<=p_at
        AND (s.rounds_a,s.rounds_b) IS DISTINCT FROM(before_score.rounds_a,before_score.rounds_b)
      ORDER BY s.captured_at LIMIT 1
    ) change ON before_score.map_number IS NOT NULL
    LEFT JOIN LATERAL (
      SELECT p.* FROM native_7x.fix_player_context p WHERE p.match_id=p_id
        AND p.captured_at BETWEEN b.event_at-interval '25 seconds' AND b.event_at AND p.known_at<=b.event_at
      ORDER BY p.captured_at DESC LIMIT 1
    ) before_players ON b.phase='live'
    LEFT JOIN LATERAL (
      SELECT p.* FROM native_7x.fix_player_context p WHERE p.match_id=p_id AND p.map_name=before_players.map_name
        AND p.round_number=before_players.round_number AND p.captured_at>b.event_at
        AND p.captured_at<=least(p_at,b.event_at+interval '2 minutes') AND p.known_at<=p_at
        AND (p.alive_a,p.alive_b,p.bomb) IS DISTINCT FROM(before_players.alive_a,before_players.alive_b,before_players.bomb)
      ORDER BY p.captured_at LIMIT 1
    ) after_players ON before_players.captured_at IS NOT NULL
    LEFT JOIN LATERAL (
      SELECT max(z.known_at) FILTER(WHERE z.known_at<=b.event_at) before_veto,
        min(z.known_at) FILTER(WHERE z.known_at>b.event_at AND z.known_at<=least(b.event_at+interval '30 minutes',b.scheduled_at)) after_veto
      FROM public.cito_series_vetoes z WHERE (z.match_id=p_id OR z.cito_match_id=b.cito_id) AND z.known_at<=p_at
    ) veto ON b.phase='pre_match'
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(to_jsonb(r) ORDER BY r.observed_at) changes FROM (
        SELECT c.fetched_at observed_at,z->>'playerName' player,z->>'changeType' action,z->>'detectedAt' detected_at,
          z->>'teamId' team
        FROM native_7x.cito_scout_cache c
        JOIN public.external_ids i ON i.external_id=c.subject AND i.source_id='cito' AND i.entity_type='team'
          AND i.entity_id IN(b.team1_id,b.team2_id)
        CROSS JOIN LATERAL jsonb_array_elements(c.payload->'changes') z
        WHERE c.kind='roster-changes' AND c.fetched_at BETWEEN b.event_at-interval '6 hours'
          AND least(p_at,b.event_at+interval '30 minutes',b.scheduled_at)
          AND z->>'detectedAt' ~ '^\d{4}-\d{2}-\d{2}T'
          AND (z->>'detectedAt')::timestamptz BETWEEN b.event_at-interval '30 minutes' AND c.fetched_at
          AND z->>'playerName' IS NOT NULL AND z->>'confidence' IN ('high','medium')
        ORDER BY c.fetched_at LIMIT 3
      ) r
    ) roster ON b.phase='pre_match'
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('key',r.event_key,'at',r.event_at,'wallet',r.wallet,'tags',r.reasons,
    'team',r.team,'market',r.market,'usd',r.usd,'phase',r.phase,'before',r.before_at,'map',r.before_map,
    'rounds_before',ARRAY[r.before_a,r.before_b],'rounds_after',ARRAY[r.after_a,r.after_b],'round_change',r.change_at,
    'alive_before',ARRAY[r.alive_a,r.alive_b],'alive_after',ARRAY[r.after_alive_a,r.after_alive_b],
    'cash_before',ARRAY[r.cash_a,r.cash_b],'cash_after',ARRAY[r.after_cash_a,r.after_cash_b],
    'bomb_before',r.bomb,'bomb_after',r.after_bomb,'player_change',r.player_change_at,
    'veto_before',r.before_veto,'veto_after',r.after_veto,'roster_changes',coalesce(r.changes,'[]'::jsonb),'covered_until',r.until_at,
    'result',CASE WHEN r.phase='pre_match' THEN
      CASE WHEN r.after_veto IS NOT NULL THEN 'veto_observado_depois'
           WHEN r.before_veto IS NOT NULL THEN 'veto_ja_observado'
           WHEN p_at<least(r.event_at+interval '30 minutes',r.scheduled_at) THEN 'aguardando' ELSE 'sem_veto_na_janela' END
      WHEN r.phase='fase_incerta' OR r.before_at IS NULL THEN 'cobertura_insuficiente'
      WHEN r.change_at IS NOT NULL AND r.after_a+r.after_b=r.before_a+r.before_b+1 THEN
        CASE WHEN (r.side='A' AND r.after_a>r.before_a) OR (r.side='B' AND r.after_b>r.before_b)
          THEN 'round_a_favor' ELSE 'round_contra' END
      WHEN r.change_at IS NOT NULL THEN 'placar_mudou'
      WHEN r.player_change_at IS NOT NULL THEN 'estado_dos_jogadores_mudou'
      WHEN p_at<r.event_at+interval '2 minutes' THEN 'aguardando'
      WHEN r.until_at>=r.event_at+interval '100 seconds' THEN 'sem_mudanca_observada'
      ELSE 'cobertura_insuficiente' END
  ) ORDER BY r.event_at DESC,r.id DESC),'[]'::jsonb) FROM review r;
$$;
REVOKE ALL ON FUNCTION native_7x.fix_wallet_game_context(uuid,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION native_7x.fix_wallet_context_summary(p_id uuid,p_at timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('at',r->>'at','description',concat(
    'Carteira ',left(r->>'wallet',6),'…',right(r->>'wallet',4),' · ',coalesce(r->>'team','lado observado'),
    ' · US$ ',round((r->>'usd')::numeric,2),' · ',
    CASE r->>'result'
      WHEN 'round_a_favor' THEN concat('o round observado favoreceu o lado comprado. Placar ',r->'rounds_before'->>0,'–',r->'rounds_before'->>1,' → ',r->'rounds_after'->>0,'–',r->'rounds_after'->>1,'.')
      WHEN 'round_contra' THEN concat('o round observado foi contra o lado comprado. Placar ',r->'rounds_before'->>0,'–',r->'rounds_before'->>1,' → ',r->'rounds_after'->>0,'–',r->'rounds_after'->>1,'.')
      WHEN 'placar_mudou' THEN 'o placar mudou depois da compra. A cobertura não permite isolar um único round.'
      WHEN 'estado_dos_jogadores_mudou' THEN concat('jogadores vivos ',r->'alive_before'->>0,' × ',r->'alive_before'->>1,' → ',r->'alive_after'->>0,' × ',r->'alive_after'->>1,
        CASE WHEN r->>'bomb_before' IS DISTINCT FROM r->>'bomb_after' AND r->>'bomb_after'='true' THEN ' · bomba plantada.' ELSE '.' END)
      WHEN 'sem_mudanca_observada' THEN 'sem mudança de placar registrada nos dois minutos seguintes.'
      WHEN 'veto_observado_depois' THEN 'a Cito registrou o veto após a compra.'
      WHEN 'veto_ja_observado' THEN 'o veto já estava registrado na Cito antes da compra.'
      WHEN 'sem_veto_na_janela' THEN 'sem registro de veto na janela acompanhada.'
      WHEN 'cobertura_insuficiente' THEN 'cobertura insuficiente para comparar a compra com o jogo.'
      ELSE 'aguardando a janela de acompanhamento.'
    END,
    CASE WHEN jsonb_array_length(r->'roster_changes')>0 THEN concat(' Elenco na janela: ',r->'roster_changes'->0->>'player','.') ELSE '' END
  )) ORDER BY r->>'at' DESC),'[]'::jsonb)
  FROM (SELECT r FROM jsonb_array_elements(native_7x.fix_wallet_game_context(p_id,p_at)) r LIMIT 4) observations;
$$;
REVOKE ALL ON FUNCTION native_7x.fix_wallet_context_summary(uuid,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION native_7x.publish_fix_wallet_watch()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE id uuid;
BEGIN
  FOR id IN SELECT DISTINCT e.match_id FROM new_wallet_watch e WHERE e.kind IN ('entrou','aumentou')
    AND e.event_at>=now()-interval '10 minutes' AND e.reasons && ARRAY['marcada','reincidente','insider','candidata_elite','seguida']::text[]
  LOOP
    PERFORM pg_notify('sevenx_fix_wallet_watch',id::text);
  END LOOP;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION native_7x.publish_fix_wallet_watch() FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE TRIGGER sevenx_fix_wallet_watch AFTER INSERT ON public.wallet_match_events
  REFERENCING NEW TABLE AS new_wallet_watch FOR EACH STATEMENT EXECUTE FUNCTION native_7x.publish_fix_wallet_watch();
NOTIFY pgrst,'reload schema';
COMMIT;
