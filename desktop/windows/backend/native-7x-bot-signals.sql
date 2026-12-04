BEGIN;

CREATE TABLE IF NOT EXISTS public.sevenx_bot_decisions (
  match_id uuid NOT NULL REFERENCES public.matches(id), mode text NOT NULL CHECK(mode IN ('pre_match','live','fix')),
  bucket bigint NOT NULL, observed_at timestamptz NOT NULL DEFAULT now(),
  team1_id uuid NOT NULL, team2_id uuid NOT NULL, category text NOT NULL,
  details jsonb NOT NULL CHECK(jsonb_typeof(details)='object'),
  PRIMARY KEY(match_id,mode,bucket)
);
ALTER TABLE public.sevenx_bot_decisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sevenx_bot_decisions FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON public.sevenx_bot_decisions TO service_role;
CREATE INDEX IF NOT EXISTS sevenx_decision_team1_history ON public.sevenx_bot_decisions(team1_id,observed_at DESC);
CREATE INDEX IF NOT EXISTS sevenx_decision_team2_history ON public.sevenx_bot_decisions(team2_id,observed_at DESC);

CREATE OR REPLACE VIEW native_7x.bot_prematch_comparison AS
WITH paired AS (
  SELECT DISTINCT ON (d.match_id) d.match_id,d.observed_at,d.team1_id,d.team2_id,m.winner_team_id,d.details->'comparison' AS result
  FROM public.sevenx_bot_decisions d JOIN public.matches m ON m.id=d.match_id
  WHERE d.mode='pre_match' AND d.observed_at<m.scheduled_at
    AND m.status='finished' AND m.winner_team_id IN (d.team1_id,d.team2_id)
    AND jsonb_typeof(d.details->'comparison')='object'
  ORDER BY d.match_id,d.observed_at
)
SELECT p.match_id,p.observed_at,v.model,v.probability,p.winner_team_id=p.team1_id AS team1_won,
  -ln(greatest(.01,CASE WHEN p.winner_team_id=p.team1_id THEN v.probability ELSE 1-v.probability END)) AS log_loss,
  (v.trade->>'eligible')::boolean AS eligible,
  CASE WHEN (v.trade->>'eligible')::boolean THEN
    CASE WHEN v.trade->>'teamId'=p.winner_team_id::text THEN 1/nullif((v.trade->>'cost')::numeric,0)-1 ELSE -1 END
  END AS simulated_unit_result
FROM paired p CROSS JOIN LATERAL (VALUES
  ('ml',(p.result->>'ml')::numeric,p.result->'replay'->0),
  ('elo',(p.result->>'elo')::numeric,p.result->'replay'->1)
) v(model,probability,trade);
REVOKE ALL ON native_7x.bot_prematch_comparison FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE VIEW native_7x.bot_cito_feature_comparison AS
WITH paired AS (
 SELECT DISTINCT ON (d.match_id,v.key) d.match_id,v.key signal,d.observed_at,
    d.team1_id=m.winner_team_id AS team1_won,
    (d.features->'scouting'->>'baseline')::double precision baseline,
    v.value::double precision variant
 FROM public.sevenx_bot_observations d JOIN public.matches m ON m.id=d.match_id
 CROSS JOIN LATERAL jsonb_each_text(d.features->'scouting'->'variants') v
 WHERE d.mode='pre_match' AND d.observed_at<least(d.kickoff_at,m.scheduled_at) AND m.status='finished'
   AND m.winner_team_id IN(d.team1_id,d.team2_id)
 ORDER BY d.match_id,v.key,d.observed_at
)
SELECT p.signal,count(*) matches,
 avg(-ln(greatest(.01,CASE WHEN p.team1_won THEN p.baseline ELSE 1-p.baseline END))) baseline_log_loss,
 avg(-ln(greatest(.01,CASE WHEN p.team1_won THEN p.variant ELSE 1-p.variant END))) variant_log_loss,
 avg(power(p.baseline-p.team1_won::integer,2)) baseline_brier,
 avg(power(p.variant-p.team1_won::integer,2)) variant_brier
FROM paired p GROUP BY p.signal;
REVOKE ALL ON native_7x.bot_cito_feature_comparison FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION native_7x.bot_signal_input(p_ids uuid[])
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  WITH candidate_wallets AS MATERIALIZED (
    SELECT lower(c->>'address') address FROM (SELECT payload FROM public.shared_cache
      WHERE key LIKE 'elite-candidates-v2:%' AND computed_at>=now()-interval '14 days' ORDER BY computed_at DESC LIMIT 1) k
    CROSS JOIN LATERAL jsonb_array_elements(coalesce(k.payload->'candidates','[]'::jsonb)) c
    WHERE c->>'address' ~* '^0x[0-9a-f]{40}$' AND c->>'score' ~ '^[0-9]{1,3}$' AND (c->>'score')::integer>=70
  )
  SELECT x || jsonb_build_object('condition',market.b->>'condition','citoId',s.cito_id,
    'token1',market.b->>CASE WHEN s.provider_swapped THEN 'token2' ELSE 'token1' END,
    'token2',market.b->>CASE WHEN s.provider_swapped THEN 'token1' ELSE 'token2' END,
    'quoteEventAt',latest.source_at,'quoteOpen',latest.market_status='open',
    'stage',m.stage,'event',t.name,'tier',t.tier,
    'prior',COALESCE(ml.probability,(x->>'prior')::numeric,elo.probability),
    'priorAt',COALESCE(ml.created_at,(x->>'priorAt')::timestamptz,elo.computed_at),
    'priorVersion',COALESCE(ml.model_version,x->>'priorVersion',CASE WHEN elo.probability IS NOT NULL THEN 'elo-series · estimativa da VPS' END),
    'eloReference',COALESCE(elo.probability,elo_shadow.probability),
    'mlContext',ml.context,
    'scout',jsonb_build_object('team1',scout.a,'team2',scout.b,'event',scout.event_info,'pool',scout.pool,
      'transferFeed',scout.transfers,
      'careers1',player_info.a,'careers2',player_info.b,'lastGame1',game_a.data,'lastGame2',game_b.data,
      'advanced',advanced.data),
    'mapHistory',coalesce(map_stats.payload,'[]'::jsonb),
    'fixWallets',coalesce(wallet_events.payload,'[]'::jsonb),
    'fixWalletContext',native_7x.fix_wallet_context_summary(m.id,now()),
    'flow1',flow.a,'flow2',flow.b,'elite1',flow.ea,'elite2',flow.eb,'similar1',flow.sa,'similar2',flow.sb,
    'memory1',mem_a.matches,'memory2',mem_b.matches,
    'archive1',coalesce(memory_a.facts,'[]'::jsonb),'archive2',coalesce(memory_b.facts,'[]'::jsonb),
    'bomb',live.bomb_planted,'roundClock',live.round_clock,'roundClockAt',live.round_clock_at,
    'bombDetail',live.bomb_detail,'roundEvents',coalesce(round_events.events,'[]'::jsonb),
    'mapSlot',CASE WHEN (catalog.positions->>native_7x.cito_map_slug(live.map_name))::integer=catalog.started_position
      THEN catalog.started_position END,
    'trained',coalesce(models.m,'{}'::jsonb))
  FROM native_7x.bot_observation_input() x
  JOIN public.matches m ON m.id=(x->>'id')::uuid
  JOIN native_7x.cito_polymarket_scope s ON s.match_id=m.id AND s.verified_at>now()-interval '20 minutes'
  LEFT JOIN public.tournaments t ON t.id=m.tournament_id
  LEFT JOIN LATERAL (
    SELECT native_7x.cito_scout_subject(x->>'providerTeam1',least(now(),m.scheduled_at)) a,
      native_7x.cito_scout_subject(x->>'providerTeam2',least(now(),m.scheduled_at)) b,
      native_7x.cito_scout_subject(fact.payload->>'eventId',least(now(),m.scheduled_at)) event_info,
      (native_7x.cito_scout_subject('global',least(now(),m.scheduled_at))->'map-pool') pool,
      (SELECT jsonb_agg(r) FROM native_7x.cito_scout_cache ts
        CROSS JOIN LATERAL jsonb_array_elements(ts.payload->'transfers') r
        WHERE ts.kind='transfers-global' AND ts.subject='global'
          AND ts.fetched_at BETWEEN least(now(),m.scheduled_at)-interval '2 days' AND least(now(),m.scheduled_at)
          AND (r->>'fromTeamId' IN(x->>'providerTeam1',x->>'providerTeam2') OR
               r->>'toTeamId' IN(x->>'providerTeam1',x->>'providerTeam2'))) transfers
    FROM (SELECT 1) singleton
    LEFT JOIN native_7x.cito_scout_cache fact ON fact.kind='match' AND fact.subject=s.cito_id
  ) scout ON true
  LEFT JOIN LATERAL (
    SELECT jsonb_agg(p.payload) FILTER(WHERE t.side=1) a,jsonb_agg(p.payload) FILTER(WHERE t.side=2) b
    FROM (VALUES(1,scout.a),(2,scout.b)) t(side,data)
    CROSS JOIN LATERAL jsonb_array_elements(coalesce(t.data->'roster'->'data'->'players','[]'::jsonb)) member
    JOIN native_7x.cito_scout_cache p ON p.kind='player-career' AND p.subject=member->>'playerId'
      AND p.fetched_at BETWEEN least(now(),m.scheduled_at)-interval '7 days' AND least(now(),m.scheduled_at)
  ) player_info ON true
  LEFT JOIN LATERAL (
    SELECT jsonb_object_agg(list.kind,list.payload) data FROM (
      SELECT c.kind,jsonb_agg(z) payload FROM native_7x.cito_scout_cache c
      CROSS JOIN LATERAL jsonb_array_elements(c.payload->'leaders') z
      WHERE c.kind IN ('pistols','opening','clutches','utility') AND c.subject='global'
        AND c.fetched_at BETWEEN least(now(),m.scheduled_at)-interval '2 days' AND least(now(),m.scheduled_at)
        AND z->>'teamId' IN (x->>'providerTeam1',x->>'providerTeam2') GROUP BY c.kind
    ) list
  ) advanced ON true
  LEFT JOIN LATERAL (
    SELECT jsonb_build_object('map',latest.map,'rounds',r.payload->'rounds','events',e.payload->'events',
      'economy',eco.payload->'players','players',coalesce(g.payload->'players',p.payload->'players')) data
    FROM (SELECT h.cito_id,h.cito_id||'-map-'||(q->>'slot') map_id,q->>'map' map
      FROM public.sevenx_cito_match_memory h CROSS JOIN LATERAL jsonb_array_elements(h.maps) q
      WHERE x->>'providerTeam1' IN(h.team_a,h.team_b) AND h.ends_at<least(now(),m.scheduled_at)
        AND h.fetched_at<=least(now(),m.scheduled_at) AND q->>'slot' ~ '^[1-5]$'
      ORDER BY h.ends_at DESC,(q->>'slot')::integer DESC LIMIT 1) latest
    LEFT JOIN native_7x.cito_scout_cache r ON r.subject=latest.map_id AND r.kind='rounds' AND r.fetched_at<=least(now(),m.scheduled_at)
    LEFT JOIN native_7x.cito_scout_cache e ON e.subject=latest.map_id AND e.kind='events' AND e.fetched_at<=least(now(),m.scheduled_at)
    LEFT JOIN native_7x.cito_scout_cache eco ON eco.subject=latest.map_id AND eco.kind='economy' AND eco.fetched_at<=least(now(),m.scheduled_at)
    LEFT JOIN native_7x.cito_scout_cache g ON g.subject=latest.map_id AND g.kind='game-stats' AND g.fetched_at<=least(now(),m.scheduled_at)
    LEFT JOIN native_7x.cito_scout_cache p ON p.subject=latest.cito_id AND p.kind='match-players' AND p.fetched_at<=least(now(),m.scheduled_at)
  ) game_a ON true
  LEFT JOIN LATERAL (
    SELECT jsonb_build_object('map',latest.map,'rounds',r.payload->'rounds','events',e.payload->'events',
      'economy',eco.payload->'players','players',coalesce(g.payload->'players',p.payload->'players')) data
    FROM (SELECT h.cito_id,h.cito_id||'-map-'||(q->>'slot') map_id,q->>'map' map
      FROM public.sevenx_cito_match_memory h CROSS JOIN LATERAL jsonb_array_elements(h.maps) q
      WHERE x->>'providerTeam2' IN(h.team_a,h.team_b) AND h.ends_at<least(now(),m.scheduled_at)
        AND h.fetched_at<=least(now(),m.scheduled_at) AND q->>'slot' ~ '^[1-5]$'
      ORDER BY h.ends_at DESC,(q->>'slot')::integer DESC LIMIT 1) latest
    LEFT JOIN native_7x.cito_scout_cache r ON r.subject=latest.map_id AND r.kind='rounds' AND r.fetched_at<=least(now(),m.scheduled_at)
    LEFT JOIN native_7x.cito_scout_cache e ON e.subject=latest.map_id AND e.kind='events' AND e.fetched_at<=least(now(),m.scheduled_at)
    LEFT JOIN native_7x.cito_scout_cache eco ON eco.subject=latest.map_id AND eco.kind='economy' AND eco.fetched_at<=least(now(),m.scheduled_at)
    LEFT JOIN native_7x.cito_scout_cache g ON g.subject=latest.map_id AND g.kind='game-stats' AND g.fetched_at<=least(now(),m.scheduled_at)
    LEFT JOIN native_7x.cito_scout_cache p ON p.subject=latest.cito_id AND p.kind='match-players' AND p.fetched_at<=least(now(),m.scheduled_at)
  ) game_b ON true
  LEFT JOIN LATERAL (
    SELECT CASE WHEN p.team1_id=m.team1_id THEN p.team1_prob ELSE 1-p.team1_prob END probability,
      p.created_at,p.model_version,
      jsonb_build_object('rest1',p.inputs->'features'->(CASE WHEN p.team1_id=m.team1_id THEN 'rest_days_a' ELSE 'rest_days_b' END),
        'rest2',p.inputs->'features'->(CASE WHEN p.team1_id=m.team1_id THEN 'rest_days_b' ELSE 'rest_days_a' END),
        'rankKnown',p.inputs->'features'->'vrs_known',
        'rank1',p.inputs->'features'->(CASE WHEN p.team1_id=m.team1_id THEN 'vrs_log_rank_a' ELSE 'vrs_log_rank_b' END),
        'rank2',p.inputs->'features'->(CASE WHEN p.team1_id=m.team1_id THEN 'vrs_log_rank_b' ELSE 'vrs_log_rank_a' END)) context
    FROM public.shadow_forecasts p
    WHERE p.match_id=m.id AND p.model_version LIKE 'logreg-v2-%'
      AND p.inputs->>'oddsUsed'='false' AND p.team1_prob BETWEEN .01 AND .99
      AND p.created_at<=now() AND p.created_at<m.scheduled_at
      AND p.created_at>=least(now(),m.scheduled_at)-interval '12 hours'
      AND p.inputs->'snapshot'->>'format'=m.format::text
      AND abs(extract(epoch FROM (m.scheduled_at-(p.inputs->'snapshot'->>'scheduled_at')::timestamptz)))<=900
      AND ((p.team1_id=m.team1_id AND p.team2_id=m.team2_id) OR (p.team1_id=m.team2_id AND p.team2_id=m.team1_id))
    ORDER BY p.created_at DESC,p.model_version LIMIT 1
  ) ml ON true
  LEFT JOIN LATERAL (
    SELECT CASE WHEN p.team1_id=m.team1_id THEN p.team1_prob ELSE 1-p.team1_prob END probability
    FROM public.shadow_forecasts p WHERE p.match_id=m.id AND p.model_version='elo-series-v1/k24'
      AND p.created_at<=now() AND p.created_at<m.scheduled_at AND p.team1_prob BETWEEN .01 AND .99
      AND ((p.team1_id=m.team1_id AND p.team2_id=m.team2_id) OR (p.team1_id=m.team2_id AND p.team2_id=m.team1_id))
    ORDER BY p.created_at DESC LIMIT 1
  ) elo_shadow ON ml.probability IS NOT NULL
  LEFT JOIN LATERAL (
    SELECT CASE WHEN v->>1=m.team1_id::text THEN (v->>3)::numeric ELSE 1-(v->>3)::numeric END probability,k.computed_at
    FROM public.shared_cache k CROSS JOIN LATERAL jsonb_array_elements(k.payload->'predictions') v
    WHERE k.key='7x-native:elo:v1' AND k.computed_at>now()-interval '45 minutes'
      AND v->>0=m.id::text AND v->>4='true' AND (v->>3)::numeric BETWEEN .01 AND .99
      AND ((v->>1=m.team1_id::text AND v->>2=m.team2_id::text) OR (v->>2=m.team1_id::text AND v->>1=m.team2_id::text))
    LIMIT 1
  ) elo ON true
  JOIN LATERAL (SELECT book.value AS b FROM jsonb_array_elements(s.poly_books) book(value) WHERE book.value->>'market'='h2h'
    AND book.value->>'condition'=lower(s.condition_id) LIMIT 1) market ON true
  LEFT JOIN native_7x.cito_live_odds latest ON latest.match_id=m.id AND latest.provider='polymarket'
    AND latest.market='h2h' AND latest.condition_id=market.b->>'condition'
  LEFT JOIN native_7x.cito_live_state live ON live.match_id=m.id
  LEFT JOIN native_7x.cito_live_map_catalog catalog ON catalog.match_id=m.id
  LEFT JOIN native_7x.cito_lab_maps official_maps ON official_maps.cito_id=s.cito_id AND official_maps.checked_at<=now()
  LEFT JOIN LATERAL (
    SELECT v.steps,v.best_of FROM public.cito_series_vetoes v
    WHERE (v.match_id=m.id OR v.cito_match_id=s.cito_id) AND v.known_at<=now()
    ORDER BY v.known_at DESC,v.id DESC LIMIT 1
  ) veto ON official_maps.veto_status='complete'
  LEFT JOIN LATERAL (
    WITH veto_maps AS (
      SELECT v->>'map' name,row_number() OVER(ORDER BY (v->>'order')::integer)::integer slot,count(*) OVER() total
      FROM jsonb_array_elements(coalesce(veto.steps,'[]'::jsonb)) v WHERE v->>'action' IN ('pick','decider')
    ), wanted AS (
      SELECT DISTINCT ON (slug) slug,name,slot FROM (
        SELECT native_7x.cito_map_slug(v->>'map') slug,v->>'map' name,
          CASE WHEN v->>'slot' ~ '^[1-5]$' THEN (v->>'slot')::integer END slot,1 source_order
        FROM jsonb_array_elements(coalesce(official_maps.maps,'[]'::jsonb)) v
        WHERE v->>'map' IS NOT NULL
        UNION ALL SELECT native_7x.cito_map_slug(v.name),v.name,v.slot,2 FROM veto_maps v
        WHERE v.total=veto.best_of AND NOT EXISTS(
          SELECT 1 FROM jsonb_array_elements(coalesce(official_maps.maps,'[]'::jsonb)) m WHERE m->>'slot'=v.slot::text
        )
        UNION ALL SELECT native_7x.cito_map_slug(live.map_name),live.map_name,NULL,3 WHERE live.map_name IS NOT NULL
      ) q WHERE slug IS NOT NULL AND slug<>'' ORDER BY slug,source_order,slot NULLS LAST
    )
    SELECT jsonb_agg(jsonb_build_object('map',w.name,'slot',w.slot,'wins1',stat.w1,'games1',stat.n1,'wins2',stat.w2,'games2',stat.n2)
      ORDER BY w.slot NULLS LAST,w.name) payload
    FROM wanted w CROSS JOIN LATERAL (
      SELECT count(*) FILTER(WHERE z.is_a) n1,count(*) FILTER(WHERE z.is_a AND z.winner=x->>'providerTeam1') w1,
        count(*) FILTER(WHERE z.is_b) n2,count(*) FILTER(WHERE z.is_b AND z.winner=x->>'providerTeam2') w2
      FROM (
        SELECT x->>'providerTeam1' IN (h.team_a,h.team_b) is_a,x->>'providerTeam2' IN (h.team_a,h.team_b) is_b,d->>'winner' winner
        FROM public.sevenx_cito_match_memory h CROSS JOIN LATERAL jsonb_array_elements(h.maps) d
        WHERE h.maps IS NOT NULL
          AND h.ends_at BETWEEN least(now(),m.scheduled_at)-interval '90 days' AND least(now(),m.scheduled_at)
          AND h.fetched_at<=least(now(),m.scheduled_at)
          AND (h.team_a IN (x->>'providerTeam1',x->>'providerTeam2') OR h.team_b IN (x->>'providerTeam1',x->>'providerTeam2'))
          AND d->>'winner' IN (h.team_a,h.team_b) AND coalesce(d->>'forfeit','false')='false'
          AND native_7x.cito_map_slug(d->>'map')=w.slug
      ) z
    ) stat
  ) map_stats ON true
  LEFT JOIN LATERAL (
    SELECT jsonb_agg(to_jsonb(e) ORDER BY e.at DESC) payload FROM (
      SELECT v.event_at at,v.wallet,v.team,v.kind,v.usd,v.market,v.reasons
      FROM public.wallet_match_events v WHERE v.match_id=m.id AND v.event_at BETWEEN now()-interval '6 hours' AND now()
      ORDER BY v.event_at DESC LIMIT 3
    ) e
  ) wallet_events ON x->>'fixLevel' IN ('suspeita','alta')
  LEFT JOIN LATERAL (
    SELECT jsonb_agg(to_jsonb(re)) events FROM (
      SELECT e.kind,e.round_number,e.actor,e.extra,e.official FROM native_7x.cito_game_events e
      WHERE e.match_id=m.id AND e.map_name=live.map_name AND e.official AND e.kind IN ('round','defuse')
      ORDER BY e.occurred_at DESC LIMIT 36
    ) re
  ) round_events ON m.status='live'
  LEFT JOIN LATERAL (
    SELECT count(*) matches FROM (SELECT h.id FROM public.matches h WHERE h.source_id='cito' AND h.status='finished'
      AND m.team1_id IN (h.team1_id,h.team2_id) AND h.scheduled_at<m.scheduled_at
      AND h.fetched_at<now()-interval '24 hours' ORDER BY h.scheduled_at DESC LIMIT 20) hist
  ) mem_a ON true
  LEFT JOIN LATERAL (
    SELECT count(*) matches FROM (SELECT h.id FROM public.matches h WHERE h.source_id='cito' AND h.status='finished'
      AND m.team2_id IN (h.team1_id,h.team2_id) AND h.scheduled_at<m.scheduled_at
      AND h.fetched_at<now()-interval '24 hours' ORDER BY h.scheduled_at DESC LIMIT 20) hist
  ) mem_b ON true
  LEFT JOIN LATERAL (SELECT jsonb_agg(k.value) facts FROM (SELECT value FROM native_7x.cito_team_memory(x->>'providerTeam1',least(now(),m.scheduled_at)) q(value) LIMIT 4) k) memory_a ON true
  LEFT JOIN LATERAL (SELECT jsonb_agg(k.value) facts FROM (SELECT value FROM native_7x.cito_team_memory(x->>'providerTeam2',least(now(),m.scheduled_at)) q(value) LIMIT 4) k) memory_b ON true
  LEFT JOIN LATERAL (
    SELECT sum(w.value_usd) FILTER(WHERE w.token_id=k.a) a,
      sum(w.value_usd) FILTER(WHERE w.token_id=k.b) b,
      sum(w.value_usd) FILTER(WHERE e.address IS NOT NULL AND w.token_id=k.a) ea,
      sum(w.value_usd) FILTER(WHERE e.address IS NOT NULL AND w.token_id=k.b) eb,
      sum(w.value_usd) FILTER(WHERE e.address IS NULL AND like_list.address IS NOT NULL AND w.token_id=k.a) sa,
      sum(w.value_usd) FILTER(WHERE e.address IS NULL AND like_list.address IS NOT NULL AND w.token_id=k.b) sb
    FROM (SELECT
      market.b->>CASE WHEN s.provider_swapped THEN 'token2' ELSE 'token1' END a,
      market.b->>CASE WHEN s.provider_swapped THEN 'token1' ELSE 'token2' END b
      WHERE x->>'fixLevel'='alta') k
    CROSS JOIN LATERAL native_7x.wallet_market_activity(m.id,market.b->>'condition') w
    LEFT JOIN public.elite_wallets e ON e.address=w.address
    LEFT JOIN candidate_wallets like_list ON like_list.address=w.address
    WHERE w.side='BUY'
  ) flow ON true
  LEFT JOIN LATERAL (
    SELECT jsonb_object_agg(ready.mode,ready.result) m FROM (
      SELECT DISTINCT ON (r.mode) r.mode,r.result FROM public.sevenx_bot_training_runs r
      WHERE r.result->>'status'='desafiante'
        AND (r.result->>'challengerLogLoss')::numeric < (r.result->>'priorLogLoss')::numeric
      ORDER BY r.mode,r.trained_at DESC,r.id DESC
    ) ready
  ) models ON true
  WHERE (SELECT auth.jwt()->>'role')='service_role'
    AND m.scheduled_at BETWEEN now()-interval '8 hours' AND now()+interval '3 hours'
    AND (p_ids IS NULL OR m.id=ANY(p_ids));
$$;
REVOKE ALL ON FUNCTION native_7x.bot_signal_input(uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION native_7x.bot_signal_input(uuid[]) TO service_role;
CREATE OR REPLACE FUNCTION public.sevenx_bot_signal_input(p_ids uuid[] DEFAULT NULL)
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT * FROM native_7x.bot_signal_input(p_ids);
$$;
REVOKE ALL ON FUNCTION public.sevenx_bot_signal_input(uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_bot_signal_input(uuid[]) TO service_role;

CREATE OR REPLACE FUNCTION native_7x.bot_settlement_inputs(p_ids uuid[])
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT jsonb_build_object('id',m.id,'team1',m.team1_id,'team2',m.team2_id,'winner',m.winner_team_id,
    'score1',m.team1_score,'score2',m.team2_score,'format',m.format,'condition',lower(s.condition_id),
    'token1',b->>CASE WHEN s.provider_swapped THEN 'token2' ELSE 'token1' END,
    'token2',b->>CASE WHEN s.provider_swapped THEN 'token1' ELSE 'token2' END,
    'status',m.status,'endedAt',m.fetched_at,'fixLevel',f.level,'fixScore',f.score,
    'rounds',logs.rounds,'provider1',pa.external_id,'provider2',pb.external_id,'maps',coalesce(archive.maps,'[]'::jsonb))
  FROM public.matches m JOIN native_7x.cito_polymarket_scope s ON s.match_id=m.id
  LEFT JOIN LATERAL (SELECT v b FROM jsonb_array_elements(s.poly_books) v
     WHERE v->>'market'='h2h' AND v->>'condition'=lower(s.condition_id) LIMIT 1) series ON true
  LEFT JOIN public.sevenx_cito_match_memory archive ON archive.cito_id=s.cito_id
  LEFT JOIN LATERAL (SELECT e.external_id FROM public.external_ids e WHERE e.entity_type='team' AND e.source_id='cito'
    AND e.entity_id=m.team1_id AND e.external_id IN (archive.team_a,archive.team_b) ORDER BY e.external_id LIMIT 1) pa ON true
  LEFT JOIN LATERAL (SELECT e.external_id FROM public.external_ids e WHERE e.entity_type='team' AND e.source_id='cito'
    AND e.entity_id=m.team2_id AND e.external_id IN (archive.team_a,archive.team_b) ORDER BY e.external_id LIMIT 1) pb ON true
  LEFT JOIN LATERAL (SELECT z.level,z.score FROM public.fix_snapshots z WHERE z.match_id=m.id ORDER BY z.as_of DESC LIMIT 1) f ON true
  LEFT JOIN LATERAL (SELECT count(*) rounds FROM native_7x.cito_game_events g WHERE g.match_id=m.id AND g.kind='round' AND g.official) logs ON true
  WHERE (SELECT auth.jwt()->>'role')='service_role' AND coalesce(cardinality(p_ids),0) BETWEEN 1 AND 50
    AND m.id=ANY(p_ids) AND m.source_id='cito' AND m.status='finished' AND m.winner_team_id IS NOT NULL
    AND NOT coalesce((archive.fact->>'isForfeit')::boolean,false);
$$;
REVOKE ALL ON FUNCTION native_7x.bot_settlement_inputs(uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION native_7x.bot_settlement_inputs(uuid[]) TO service_role;
CREATE OR REPLACE FUNCTION public.sevenx_bot_settlement_inputs(p_ids uuid[])
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT * FROM native_7x.bot_settlement_inputs(p_ids);
$$;
REVOKE ALL ON FUNCTION public.sevenx_bot_settlement_inputs(uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_bot_settlement_inputs(uuid[]) TO service_role;

CREATE OR REPLACE FUNCTION public.sevenx_bot_record_book_samples(p_samples jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF (SELECT auth.jwt()->>'role') IS DISTINCT FROM 'service_role'
     OR jsonb_typeof(p_samples)<>'array' OR jsonb_array_length(p_samples)>200 THEN RETURN false; END IF;
  INSERT INTO native_7x.bot_quote_history AS q(condition_id,sample_bucket,observed_at,odd1,odd2)
  SELECT condition,floor(at/10000.0),min(to_timestamp(at/1000.0)),max(odd1),max(odd2)
  FROM jsonb_to_recordset(p_samples) r(condition text,at bigint,odd1 numeric,odd2 numeric)
  WHERE condition~'^0x[0-9a-f]{64}$' AND to_timestamp(at/1000.0) BETWEEN now()-interval '2 minutes' AND now()
    AND (odd1 IS NULL OR odd1>1) AND (odd2 IS NULL OR odd2>1)
  GROUP BY condition,floor(at/10000.0)
  ON CONFLICT (condition_id,sample_bucket) DO UPDATE
    SET odd1=coalesce(q.odd1,EXCLUDED.odd1),odd2=coalesce(q.odd2,EXCLUDED.odd2)
    WHERE (q.odd1 IS NULL AND EXCLUDED.odd1 IS NOT NULL) OR (q.odd2 IS NULL AND EXCLUDED.odd2 IS NOT NULL);
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.sevenx_bot_record_book_samples(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_bot_record_book_samples(jsonb) TO service_role;

NOTIFY pgrst,'reload schema';
COMMIT;
