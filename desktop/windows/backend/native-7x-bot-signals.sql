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

CREATE OR REPLACE FUNCTION native_7x.bot_signal_input(p_ids uuid[])
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  WITH candidate_wallets AS MATERIALIZED (
    SELECT lower(c->>'address') address FROM (SELECT payload FROM public.shared_cache
      WHERE key LIKE 'elite-candidates-v2:%' AND computed_at>=now()-interval '14 days' ORDER BY computed_at DESC LIMIT 1) k
    CROSS JOIN LATERAL jsonb_array_elements(coalesce(k.payload->'candidates','[]'::jsonb)) c
    WHERE c->>'address' ~* '^0x[0-9a-f]{40}$' AND c->>'score' ~ '^[0-9]{1,3}$' AND (c->>'score')::integer>=70
  )
  SELECT x || jsonb_build_object('condition',market.b->>'condition',
    'token1',market.b->>CASE WHEN s.provider_swapped THEN 'token2' ELSE 'token1' END,
    'token2',market.b->>CASE WHEN s.provider_swapped THEN 'token1' ELSE 'token2' END,
    'quoteEventAt',latest.source_at,'quoteOpen',latest.market_status='open',
    'stage',m.stage,'event',t.name,'tier',t.tier,
    'prior',COALESCE((x->>'prior')::numeric,elo.probability),
    'priorAt',COALESCE((x->>'priorAt')::timestamptz,elo.computed_at),
    'priorVersion',COALESCE(x->>'priorVersion',CASE WHEN elo.probability IS NOT NULL THEN 'elo-series · estimativa da VPS' END),
    'flow1',flow.a,'flow2',flow.b,'elite1',flow.ea,'elite2',flow.eb,'similar1',flow.sa,'similar2',flow.sb,
    'memory1',mem_a.matches,'memory2',mem_b.matches,
    'archive1',coalesce(memory_a.facts,'[]'::jsonb),'archive2',coalesce(memory_b.facts,'[]'::jsonb),
    'bomb',live.bomb_planted,'roundEvents',coalesce(round_events.events,'[]'::jsonb),
    'mapSlot',CASE WHEN (catalog.positions->>native_7x.cito_map_slug(live.map_name))::integer=catalog.started_position
      THEN catalog.started_position END,
    'trained',coalesce(models.m,'{}'::jsonb))
  FROM native_7x.bot_observation_input() x
  JOIN public.matches m ON m.id=(x->>'id')::uuid
  JOIN native_7x.cito_polymarket_scope s ON s.match_id=m.id AND s.verified_at>now()-interval '20 minutes'
  LEFT JOIN public.tournaments t ON t.id=m.tournament_id
  LEFT JOIN LATERAL (
    SELECT CASE WHEN v->>1=m.team1_id::text THEN (v->>3)::numeric ELSE 1-(v->>3)::numeric END probability,k.computed_at
    FROM public.shared_cache k CROSS JOIN LATERAL jsonb_array_elements(k.payload->'predictions') v
    WHERE k.key='7x-native:elo:v1' AND k.computed_at>now()-interval '45 minutes'
      AND v->>0=m.id::text AND v->>4='true' AND (v->>3)::numeric BETWEEN .01 AND .99
      AND ((v->>1=m.team1_id::text AND v->>2=m.team2_id::text) OR (v->>2=m.team1_id::text AND v->>1=m.team2_id::text))
    LIMIT 1
  ) elo ON true
  JOIN LATERAL (SELECT b FROM jsonb_array_elements(s.poly_books) b WHERE b->>'market'='h2h'
    AND b->>'condition'=lower(s.condition_id) LIMIT 1) market ON true
  LEFT JOIN native_7x.cito_live_odds latest ON latest.match_id=m.id AND latest.provider='polymarket'
    AND latest.market='h2h' AND latest.condition_id=market.b->>'condition'
  LEFT JOIN native_7x.cito_live_state live ON live.match_id=m.id
  LEFT JOIN native_7x.cito_live_map_catalog catalog ON catalog.match_id=m.id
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
    SELECT sum(w.value_usd) FILTER(WHERE lower(trim(w.outcome))=lower(trim(x->>'team1Name'))) a,
      sum(w.value_usd) FILTER(WHERE lower(trim(w.outcome))=lower(trim(x->>'team2Name'))) b,
      sum(w.value_usd) FILTER(WHERE e.address IS NOT NULL AND lower(trim(w.outcome))=lower(trim(x->>'team1Name'))) ea,
      sum(w.value_usd) FILTER(WHERE e.address IS NOT NULL AND lower(trim(w.outcome))=lower(trim(x->>'team2Name'))) eb,
      sum(w.value_usd) FILTER(WHERE e.address IS NULL AND like_list.address IS NOT NULL AND lower(trim(w.outcome))=lower(trim(x->>'team1Name'))) sa,
      sum(w.value_usd) FILTER(WHERE e.address IS NULL AND like_list.address IS NOT NULL AND lower(trim(w.outcome))=lower(trim(x->>'team2Name'))) sb
    FROM public.wallet_trades w JOIN public.wallet_addresses wa ON wa.id=w.wallet_id
    LEFT JOIN public.elite_wallets e ON lower(e.address)=lower(wa.address)
    LEFT JOIN candidate_wallets like_list ON like_list.address=lower(wa.address)
    WHERE x->>'fixLevel'='alta' AND w.condition_id=market.b->>'condition' AND upper(w.side::text)='BUY'
      AND w.timestamp>=now()-interval '6 hours' AND w.timestamp<=now() AND w.received_at<=now()
  ) flow ON true
  LEFT JOIN LATERAL (
    SELECT jsonb_object_agg(ready.mode,ready.result) m FROM (
      SELECT DISTINCT ON (r.mode) r.mode,r.result FROM public.sevenx_bot_training_runs r
      WHERE r.result->>'status'='desafiante' ORDER BY r.mode,r.trained_at DESC,r.id DESC
    ) ready
  ) models ON true
  WHERE (SELECT auth.jwt()->>'role')='service_role' AND (p_ids IS NULL OR m.id=ANY(p_ids));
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
