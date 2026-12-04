BEGIN;

CREATE TABLE IF NOT EXISTS native_7x.bot_market_study (
  match_id uuid NOT NULL REFERENCES public.matches(id),
  condition_id text NOT NULL,
  bucket bigint NOT NULL,
  observed_at timestamptz NOT NULL,
  market_name text,
  phase text NOT NULL CHECK(phase IN ('upcoming','live')),
  state jsonb NOT NULL,
  PRIMARY KEY(match_id,condition_id,phase,bucket)
);
CREATE TABLE IF NOT EXISTS native_7x.bot_result_study (
  match_id uuid NOT NULL REFERENCES public.matches(id),
  revision text NOT NULL,
  observed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  first_result_seen timestamptz NOT NULL,
  result jsonb NOT NULL,
  PRIMARY KEY(match_id,revision)
);
REVOKE ALL ON native_7x.bot_market_study,native_7x.bot_result_study FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE VIEW native_7x.bot_study_win_rate AS
WITH latest AS (
  SELECT DISTINCT ON (match_id) match_id,first_result_seen,result
  FROM native_7x.bot_result_study ORDER BY match_id,observed_at DESC,revision
), forecasts AS (
  SELECT DISTINCT ON (r.match_id,v->>'mode') r.match_id,v->>'mode' AS mode,v
  FROM latest r CROSS JOIN LATERAL jsonb_array_elements(r.result->'forecast_review') v
  ORDER BY r.match_id,v->>'mode',v->>'at'
)
SELECT mode,count(*) AS forecasts,count(*) FILTER(WHERE v->>'hit' IS NULL) AS neutral,
  count(*) FILTER(WHERE v->>'hit'='true') AS wins,
  count(*) FILTER(WHERE v->>'hit'='false') AS losses,
  round(count(*) FILTER(WHERE v->>'hit'='true')::numeric / nullif(count(v->>'hit'),0),4) AS win_rate
FROM forecasts GROUP BY mode;
REVOKE ALL ON native_7x.bot_study_win_rate FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.sevenx_bot_study_refresh()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE traces integer;
DECLARE reviews integer;
BEGIN
 IF (SELECT auth.jwt()->>'role') IS DISTINCT FROM 'service_role' THEN
   RAISE EXCEPTION 'Estudo interno do 7x' USING ERRCODE='42501';
 END IF;
 IF NOT pg_try_advisory_xact_lock(775783006) THEN RETURN jsonb_build_object('busy',true); END IF;
 WITH fixtures AS MATERIALIZED (
   SELECT m.id,m.status::text phase,s.poly_books,s.provider_swapped,floor(extract(epoch FROM now())/
     CASE WHEN m.status='live' THEN 60 ELSE 300 END)::bigint bucket
   FROM native_7x.cito_polymarket_scope s JOIN public.matches m ON m.id=s.match_id
   WHERE m.status IN ('live','upcoming') AND m.scheduled_at BETWEEN now()-interval '24 hours' AND now()+interval '12 hours'
     AND (m.status='live' OR m.scheduled_at>now())
 ), outstanding AS MATERIALIZED (
   SELECT f.id,f.phase,f.bucket,f.poly_books,f.provider_swapped,l.condition_id,l.market_name
   FROM fixtures f JOIN public.match_market_links l ON l.match_id=f.id
   WHERE NOT EXISTS(SELECT FROM native_7x.bot_market_study t
     WHERE t.match_id=f.id AND t.condition_id=l.condition_id AND t.phase=f.phase AND t.bucket=f.bucket)
 ), activity AS MATERIALIZED (
   SELECT f.id,p.condition_id,p.token_id,count(*) fills,
     sum(p.value_usd) FILTER(WHERE p.side='BUY') buys,
     sum(p.value_usd) FILTER(WHERE p.side='SELL') sells
   FROM (SELECT DISTINCT id FROM outstanding) f CROSS JOIN LATERAL native_7x.wallet_market_activity(f.id) p
   WHERE p.event_at>=now()-interval '5 minutes' GROUP BY f.id,p.condition_id,p.token_id
 )
 INSERT INTO native_7x.bot_market_study(match_id,condition_id,bucket,observed_at,market_name,phase,state)
 SELECT f.id,f.condition_id,f.bucket,now(),f.market_name,f.phase,
   jsonb_build_object('quoteAt',q.source_at,'odds1',q.team1_odds,'odds2',q.team2_odds,
     'marketStatus',q.market_status,'outcomes',flow.outcomes,'series_market',book.market='h2h',
     'cito',CASE WHEN s.captured_at>=now()-interval '45 seconds' THEN
       jsonb_build_object('at',s.captured_at,'map',s.map_name,'round',s.current_round,'rounds',ARRAY[s.round1,s.round2]) END)
 FROM outstanding f LEFT JOIN native_7x.cito_live_state s ON s.match_id=f.id AND f.phase='live'
 LEFT JOIN LATERAL (
   SELECT item->>'market' market,item->>CASE WHEN f.provider_swapped THEN 'token2' ELSE 'token1' END token1,
     item->>CASE WHEN f.provider_swapped THEN 'token1' ELSE 'token2' END token2
   FROM jsonb_array_elements(f.poly_books) item WHERE item->>'condition'=f.condition_id
   ORDER BY (item->>'market'='h2h') DESC LIMIT 1
 ) book ON true
 LEFT JOIN LATERAL (
   SELECT z.source_at,z.team1_odds,z.team2_odds,z.market_status
   FROM native_7x.cito_live_odds z WHERE z.match_id=f.id AND z.condition_id=f.condition_id
     AND z.provider='polymarket' AND z.source_at BETWEEN now()-interval '5 minutes' AND now()
   ORDER BY z.source_at DESC LIMIT 1
 ) q ON true
 LEFT JOIN LATERAL (
   SELECT jsonb_agg(jsonb_build_object('token',t.token_id,'side',CASE WHEN t.token_id=book.token1 THEN 'A' WHEN t.token_id=book.token2 THEN 'B' END,
     'fills',t.fills,'buys',t.buys,'sells',t.sells)
      ORDER BY t.token_id) outcomes FROM activity t WHERE t.id=f.id AND t.condition_id=f.condition_id
 ) flow ON true
 ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS traces=ROW_COUNT;

 WITH finished AS MATERIALIZED (
   SELECT m.id,s.cito_id,m.team1_id,m.team2_id,m.winner_team_id,m.team1_score,m.team2_score,m.scheduled_at,
     h.ends_at,h.first_seen_at,h.maps,h.team_a,h.team_b,h.fact
   FROM native_7x.cito_polymarket_scope s JOIN public.matches m ON m.id=s.match_id
   LEFT JOIN public.sevenx_cito_match_memory h ON h.cito_id=s.cito_id AND h.winner IN(h.team_a,h.team_b)
   WHERE m.source_id='cito' AND m.status='finished' AND m.winner_team_id IN(m.team1_id,m.team2_id)
     AND m.scheduled_at BETWEEN now()-interval '36 hours' AND now()
 ), bank AS MATERIALIZED (
   SELECT v FROM public.shared_cache c CROSS JOIN LATERAL jsonb_array_elements(c.payload) v
   WHERE c.key='7x-native:bot-dashboard:v1'
 ), reviews_for_day AS (
   SELECT f.id,coalesce(previous.first_result_seen,greatest(f.ends_at,f.first_seen_at),now()) first_result_seen,
     jsonb_build_object('cito_id',f.cito_id,'winner',f.winner_team_id,
       'series',ARRAY[f.team1_score,f.team2_score],'official_end',f.ends_at,'result_type',f.fact->>'resultType',
       'maps',coalesce(maps.summary,'[]'),'markets',coalesce(markets.summary,'[]'),
       'forecast_review',coalesce(study.predictions,'[]'),'recorded_entry',coalesce(trade.recorded,false),
       'entries',coalesce(trade.positions,'[]'),
       'score_turn',turn.context,
       'cito_rounds_observed',coalesce(rounds.n,0),
       'coverage',CASE WHEN study.predictions IS NULL THEN 'sem_previsao_anterior'
         WHEN study.directional THEN 'previsao_conferida' ELSE 'referencia_neutra' END) report
   FROM finished f
   LEFT JOIN LATERAL (SELECT min(r.first_result_seen) first_result_seen FROM native_7x.bot_result_study r WHERE r.match_id=f.id) previous ON true
   LEFT JOIN LATERAL (
     SELECT jsonb_agg(jsonb_build_object('slot',v->'slot','name',v->'map','score',jsonb_build_array(v->'score1',v->'score2'),
       'winner_cito',v->'winner','forfeit',v->'forfeit') ORDER BY v->>'slot') summary
     FROM jsonb_array_elements(coalesce(f.maps,'[]')) v
   ) maps ON true
   LEFT JOIN LATERAL (
     SELECT jsonb_agg(jsonb_build_object('condition',l.condition_id,'name',l.market_name,
       'quotes',coalesce(t.quotes,0),'wallet_windows',coalesce(t.windows,0),'cited_round_windows',coalesce(t.cito,0))
       ORDER BY l.condition_id) summary
     FROM public.match_market_links l LEFT JOIN LATERAL (
       SELECT count(*) FILTER(WHERE jsonb_typeof(o.state->'quoteAt')='string') quotes,
         count(*) FILTER(WHERE jsonb_typeof(o.state->'outcomes')='array') windows,
         count(*) FILTER(WHERE jsonb_typeof(o.state->'cito')='object') cito
       FROM native_7x.bot_market_study o WHERE o.match_id=f.id AND o.condition_id=l.condition_id
     ) t ON true WHERE l.match_id=f.id
   ) markets ON true
   LEFT JOIN LATERAL (
     SELECT bool_or(z.team_id IS NOT NULL) directional,
       jsonb_agg(jsonb_build_object('mode',z.mode,'phase',z.phase,'at',z.observed_at,'pick',z.team_id,'p',z.probability,
       'team1_probability',z.team1_probability,'baseline',z.baseline,
       'model',z.version,'hit',z.team_id=f.winner_team_id::text,'context',z.context,
       'actual_winner',f.winner_team_id,'actual_score',ARRAY[f.team1_score,f.team2_score],
       'evaluation',CASE WHEN z.team_id IS NULL THEN 'Referência neutra: sem favorito.'
         WHEN z.team_id=f.winner_team_id::text THEN 'O lado previsto venceu a série.'
         ELSE 'O lado previsto perdeu a série.' END,
       'observed_signals',z.features,'evidence',z.evidence) ORDER BY z.observed_at) predictions
     FROM (
       SELECT DISTINCT ON(o.mode,o.phase) o.mode,o.phase,o.observed_at,w.pick->>'teamId' team_id,
         w.pick->'probability' probability,w.pick->>'version' version,
         w.pick->'team1Probability' team1_probability,w.pick->'baseline' baseline,
         o.features->'context' context,o.features-'watch'-'context'-'scouting' features,o.evidence
       FROM public.sevenx_bot_observations o
       CROSS JOIN LATERAL (
         SELECT CASE WHEN jsonb_typeof(o.features->'prior')='number' THEN (o.features->>'prior')::numeric END probability
       ) prior
       CROSS JOIN LATERAL (
         SELECT coalesce(nullif(o.features->'watch','null'::jsonb),
           CASE WHEN o.mode='pre_match' AND o.phase='upcoming'
               AND prior.probability BETWEEN .01 AND .99 AND prior.probability<>.5
             THEN jsonb_build_object('teamId',CASE WHEN prior.probability>.5 THEN o.team1_id ELSE o.team2_id END,
               'probability',greatest(prior.probability,1-prior.probability),'team1Probability',prior.probability,
               'baseline',true,'version','Base pré-jogo arquivada') END) pick
       ) w
       WHERE o.match_id=f.id
         AND o.observed_at<coalesce(f.ends_at,previous.first_result_seen,now())
         AND (w.pick->>'teamId' IN(f.team1_id::text,f.team2_id::text)
           OR w.pick->'team1Probability'='0.5'::jsonb AND w.pick->'baseline'='true'::jsonb)
         AND (o.phase<>'upcoming' OR o.observed_at<least(o.kickoff_at,f.scheduled_at))
       ORDER BY o.mode,o.phase,(w.pick->>'teamId' IS NULL),o.observed_at
     ) z
   ) study ON true
   LEFT JOIN LATERAL (
     SELECT count(*)>0 OR EXISTS(SELECT FROM public.sevenx_bot_decisions d WHERE d.match_id=f.id AND d.category='entrada_simulada') recorded,
       jsonb_agg(jsonb_build_object('mode',v->'mode','phase',v->'phase','market',v->'market','pick',v->'pick',
         'entry_odds',v->'odds','opened_at',v->'opened_at','state',v->'state','profit',v->'profit') ORDER BY v->>'opened_at') positions
     FROM bank WHERE v->>'match_id'=f.id::text
   ) trade ON true
   LEFT JOIN LATERAL (
     SELECT jsonb_build_object('map',q.map_number,'before',q.previous_rounds,'after',ARRAY[q.rounds_a,q.rounds_b],'at',q.captured_at) context
     FROM (
       SELECT s.*,lag(sign(s.rounds_a-s.rounds_b)) OVER (PARTITION BY s.map_number ORDER BY s.captured_at) previous_lead,
         lag(ARRAY[s.rounds_a,s.rounds_b]) OVER(PARTITION BY s.map_number ORDER BY s.captured_at) previous_rounds
       FROM native_7x.fix_cito_score s WHERE s.match_id=f.id AND s.map_number IS NOT NULL AND s.rounds_a<>s.rounds_b
     ) q WHERE q.previous_lead IS NOT NULL AND q.previous_lead<>sign(q.rounds_a-q.rounds_b)
     ORDER BY q.captured_at DESC LIMIT 1
   ) turn ON true
   LEFT JOIN LATERAL (
     SELECT count(DISTINCT (s.map_number,s.rounds_a,s.rounds_b)) FILTER(WHERE s.rounds_a+s.rounds_b>0) n
     FROM native_7x.fix_cito_score s WHERE s.match_id=f.id AND s.map_number IS NOT NULL
   ) rounds ON true
 )
 INSERT INTO native_7x.bot_result_study(match_id,revision,first_result_seen,result)
 SELECT id,md5(report::text),first_result_seen,report FROM reviews_for_day
 ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS reviews=ROW_COUNT;
 RETURN jsonb_build_object('market_snapshots',traces,'postgame_reviews',reviews);
END
$$;
REVOKE ALL ON FUNCTION public.sevenx_bot_study_refresh() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_bot_study_refresh() TO service_role;

CREATE OR REPLACE FUNCTION public.sevenx_bot_training_input(p_offset integer DEFAULT 0)
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  WITH results AS MATERIALIZED (
    SELECT DISTINCT ON (r.match_id) r.match_id,r.first_result_seen,r.result FROM native_7x.bot_result_study r
    ORDER BY r.match_id,r.observed_at DESC,r.revision
  ), eligible AS (
    SELECT DISTINCT ON(o.match_id,o.mode) o.*,
      coalesce(r.first_result_seen,m.fetched_at) known_at,m.winner_team_id
    FROM public.sevenx_bot_observations o JOIN public.matches m ON m.id=o.match_id
    LEFT JOIN results r ON r.match_id=m.id AND r.result->>'winner'=m.winner_team_id::text
    WHERE (SELECT auth.jwt()->>'role')='service_role' AND m.source_id='cito' AND m.status='finished'
      AND m.winner_team_id IN(o.team1_id,o.team2_id) AND m.team1_id IN(o.team1_id,o.team2_id) AND m.team2_id IN(o.team1_id,o.team2_id)
      AND coalesce(r.first_result_seen,m.fetched_at)<=now()-interval '24 hours'
      AND jsonb_typeof(o.features->'prior')='number'
      AND o.observed_at<coalesce((r.result->>'official_end')::timestamptz,r.first_result_seen,m.fetched_at)
      AND ((o.phase='upcoming' AND o.observed_at<least(o.kickoff_at,m.scheduled_at))
        OR (o.phase='live' AND o.observed_at>=o.kickoff_at AND jsonb_typeof(o.features->'roundScore')='number'))
    ORDER BY o.match_id,o.mode,o.observed_at
  )
  SELECT jsonb_build_object('matchId',o.match_id,'team1Id',o.team1_id,'team2Id',o.team2_id,'mode',o.mode,'phase',o.phase,
    'features',CASE WHEN flow.a+flow.b>0 AND o.features->>'moneyShare' IS NULL
      THEN o.features||jsonb_build_object('moneyShare',(flow.a-flow.b)/(flow.a+flow.b)) ELSE o.features END,
    'featureVersion',o.feature_version,'capturedAt',extract(epoch FROM o.observed_at)*1000,
    'kickoffAt',extract(epoch FROM o.kickoff_at)*1000,'resultObservedAt',extract(epoch FROM o.known_at)*1000,'winnerTeamId',o.winner_team_id)
  FROM eligible o
  LEFT JOIN LATERAL (
    SELECT sum((x->>'buys')::numeric) FILTER(WHERE x->>'side'='A') a,sum((x->>'buys')::numeric) FILTER(WHERE x->>'side'='B') b
    FROM (SELECT t.state->'outcomes' outcomes FROM native_7x.bot_market_study t
      WHERE t.match_id=o.match_id AND t.phase=o.phase AND t.state->>'series_market'='true'
        AND t.observed_at BETWEEN o.observed_at-interval '4 minutes' AND o.observed_at ORDER BY t.observed_at DESC LIMIT 1) q
    CROSS JOIN LATERAL jsonb_array_elements(nullif(q.outcomes,'null'::jsonb)) x
  ) flow ON o.mode='fix'
  ORDER BY o.match_id,o.mode LIMIT 500 OFFSET greatest(0,p_offset);
$$;
REVOKE ALL ON FUNCTION public.sevenx_bot_training_input(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_bot_training_input(integer) TO service_role;

NOTIFY pgrst,'reload schema';
COMMIT;
