BEGIN;

CREATE TABLE IF NOT EXISTS public.sevenx_bot_observations (
  match_id uuid NOT NULL REFERENCES public.matches(id),
  observed_at timestamptz NOT NULL DEFAULT now(),
  bucket bigint NOT NULL,
  feature_version text NOT NULL,
  mode text NOT NULL CHECK (mode IN ('pre_match','live','fix')),
  phase text NOT NULL CHECK (phase IN ('upcoming','live')),
  team1_id uuid NOT NULL REFERENCES public.teams(id),
  team2_id uuid NOT NULL REFERENCES public.teams(id),
  kickoff_at timestamptz NOT NULL,
  features jsonb NOT NULL CHECK (jsonb_typeof(features)='object'),
  evidence jsonb NOT NULL CHECK (jsonb_typeof(evidence)='array'),
  PRIMARY KEY (match_id,mode,feature_version,bucket),
  CHECK (team1_id<>team2_id)
);
ALTER TABLE public.sevenx_bot_observations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sevenx_bot_observations FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON public.sevenx_bot_observations TO service_role;

CREATE OR REPLACE FUNCTION native_7x.bot_observation_input()
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT jsonb_build_object(
    'id',m.id,'status',m.status,'scheduledAt',m.scheduled_at,'format',m.format,
    'team1',m.team1_id,'team2',m.team2_id,'team1Name',a.name,'team2Name',b.name,
    'citoSeenAt',m.fetched_at,'series1',f.series1,'series2',f.series2,
    'providerTeam1',ids_a.external_id,'providerTeam2',ids_b.external_id,
    'map',ls.map_name,'round',ls.current_round,'round1',ls.round1,'round2',ls.round2,
    'liveAt',ls.captured_at,'players',lp.players,'playersAt',lp.captured_at,
    'prior',CASE WHEN p.team1_id=m.team1_id THEN p.team1_prob ELSE 1-p.team1_prob END,
    'priorAt',p.created_at,'priorVersion',p.model_version,
    'formA',form_a.won,'formB',form_b.won,'formSampleA',form_a.sample,'formSampleB',form_b.sample,
    'fixLevel',fs.level,'fixSide',fs.side,'fixScore',fs.score,'fixAt',fs.as_of,'fixReasons',fs.reasons,
    'marketVerified',scope.match_id IS NOT NULL
  )
  FROM public.matches m
  JOIN public.teams a ON a.id=m.team1_id JOIN public.teams b ON b.id=m.team2_id
  LEFT JOIN native_7x.cito_polymarket_scope scope ON scope.match_id=m.id
  LEFT JOIN LATERAL (SELECT e.external_id FROM public.external_ids e WHERE e.source_id='cito' AND e.entity_type='team' AND e.entity_id=m.team1_id ORDER BY e.external_id LIMIT 1) ids_a ON true
  LEFT JOIN LATERAL (SELECT e.external_id FROM public.external_ids e WHERE e.source_id='cito' AND e.entity_type='team' AND e.entity_id=m.team2_id ORDER BY e.external_id LIMIT 1) ids_b ON true
  LEFT JOIN native_7x.cito_room_match_facts f ON f.match_id=m.id
  LEFT JOIN native_7x.cito_live_state ls ON ls.match_id=m.id
  LEFT JOIN native_7x.cito_live_players lp ON lp.match_id=m.id AND lp.map_name=ls.map_name AND lp.current_round=ls.current_round
  LEFT JOIN LATERAL (
    SELECT s.team1_id,s.team1_prob,s.created_at,s.model_version
    FROM public.shadow_forecasts s WHERE s.match_id=m.id AND s.model_role='champion'
      AND s.created_at<m.scheduled_at AND s.created_at<=now()
      AND ((s.team1_id=m.team1_id AND s.team2_id=m.team2_id) OR (s.team2_id=m.team1_id AND s.team1_id=m.team2_id))
    ORDER BY s.created_at DESC LIMIT 1
  ) p ON true
  LEFT JOIN LATERAL (
    SELECT t.level,t.side,t.score,t.as_of,t.reasons FROM public.fix_snapshots t
    WHERE t.match_id=m.id AND t.model_version='fix-v10' AND t.as_of<=now() ORDER BY t.as_of DESC,t.id DESC LIMIT 1
  ) fs ON true
  LEFT JOIN LATERAL (
    SELECT count(*) sample,count(*) FILTER(WHERE h.winner_team_id=m.team1_id) won FROM (
      SELECT h.winner_team_id FROM public.matches h
      WHERE h.source_id='cito' AND h.status='finished' AND h.winner_team_id IS NOT NULL
        AND m.team1_id IN (h.team1_id,h.team2_id) AND h.scheduled_at<least(now(),m.scheduled_at)-interval '24 hours'
        AND h.fetched_at<=now() ORDER BY h.scheduled_at DESC LIMIT 10
    ) h
  ) form_a ON true
  LEFT JOIN LATERAL (
    SELECT count(*) sample,count(*) FILTER(WHERE h.winner_team_id=m.team2_id) won FROM (
      SELECT h.winner_team_id FROM public.matches h
      WHERE h.source_id='cito' AND h.status='finished' AND h.winner_team_id IS NOT NULL
        AND m.team2_id IN (h.team1_id,h.team2_id) AND h.scheduled_at<least(now(),m.scheduled_at)-interval '24 hours'
        AND h.fetched_at<=now() ORDER BY h.scheduled_at DESC LIMIT 10
    ) h
  ) form_b ON true
  WHERE (SELECT auth.jwt()->>'role')='service_role' AND m.source_id='cito'
    AND m.status IN ('upcoming','live')
    AND ((scope.match_id IS NOT NULL AND m.scheduled_at BETWEEN now()-interval '24 hours' AND now()+interval '12 hours')
      OR m.scheduled_at BETWEEN now()-interval '8 hours' AND now()+interval '3 hours')
    AND (m.status='live' OR m.scheduled_at>now())
  ORDER BY (scope.match_id IS NOT NULL) DESC,(m.status='live') DESC,m.scheduled_at;
$$;
REVOKE EXECUTE ON FUNCTION native_7x.bot_observation_input() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION native_7x.bot_observation_input() TO service_role;

CREATE OR REPLACE FUNCTION public.sevenx_bot_observation_input()
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT * FROM native_7x.bot_observation_input();
$$;
REVOKE EXECUTE ON FUNCTION public.sevenx_bot_observation_input() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_bot_observation_input() TO service_role;

CREATE TABLE IF NOT EXISTS public.sevenx_bot_training_runs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  trained_at timestamptz NOT NULL DEFAULT now(),
  mode text NOT NULL CHECK (mode IN ('pre_match','live','fix')),
  result jsonb NOT NULL CHECK (jsonb_typeof(result)='object')
);
ALTER TABLE public.sevenx_bot_training_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sevenx_bot_training_runs FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON public.sevenx_bot_training_runs TO service_role;

CREATE OR REPLACE FUNCTION public.sevenx_bot_training_input(p_offset integer DEFAULT 0)
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT jsonb_build_object(
    'matchId',o.match_id,'team1Id',o.team1_id,'team2Id',o.team2_id,'mode',o.mode,'phase',o.phase,
    'features',o.features,'featureVersion',o.feature_version,
    'capturedAt',extract(epoch FROM o.observed_at)*1000,'kickoffAt',extract(epoch FROM o.kickoff_at)*1000,
    'resultObservedAt',extract(epoch FROM m.fetched_at)*1000,'winnerTeamId',m.winner_team_id
  )
  FROM (
    SELECT DISTINCT ON (x.match_id,x.mode) x.* FROM public.sevenx_bot_observations x
    WHERE x.features->>'prior' IS NOT NULL
    ORDER BY x.match_id,x.mode,x.observed_at
  ) o JOIN public.matches m ON m.id=o.match_id
  WHERE m.source_id='cito' AND m.status='finished' AND m.winner_team_id IN (o.team1_id,o.team2_id)
    AND m.team1_id IN (o.team1_id,o.team2_id) AND m.team2_id IN (o.team1_id,o.team2_id)
    AND m.fetched_at<=now()-interval '24 hours'
  ORDER BY o.match_id,o.mode LIMIT 500 OFFSET greatest(0,p_offset);
$$;
REVOKE EXECUTE ON FUNCTION public.sevenx_bot_training_input(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_bot_training_input(integer) TO service_role;

NOTIFY pgrst,'reload schema';
COMMIT;
