BEGIN;
CREATE TABLE IF NOT EXISTS public.sevenx_cito_match_memory (
  cito_id text PRIMARY KEY CHECK(cito_id~'^cs2-match-[0-9]+$'),
  team_a text NOT NULL,team_b text NOT NULL,winner text NOT NULL CHECK(winner IN (team_a,team_b)),
  starts_at timestamptz NOT NULL,ends_at timestamptz NOT NULL CHECK(ends_at>=starts_at),
  fact jsonb NOT NULL CHECK(jsonb_typeof(fact)='object'), maps jsonb CHECK(maps IS NULL OR jsonb_typeof(maps)='array'),
  source_id text NOT NULL DEFAULT 'cito',source_url text NOT NULL,
  first_seen_at timestamptz NOT NULL DEFAULT now(),fetched_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.sevenx_cito_match_memory ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sevenx_cito_match_memory FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON public.sevenx_cito_match_memory TO service_role;
CREATE INDEX IF NOT EXISTS sevenx_cito_memory_a ON public.sevenx_cito_match_memory(team_a,ends_at DESC);
CREATE INDEX IF NOT EXISTS sevenx_cito_memory_b ON public.sevenx_cito_match_memory(team_b,ends_at DESC);

CREATE TABLE IF NOT EXISTS public.sevenx_cito_future (
  cito_id text PRIMARY KEY CHECK(cito_id~'^cs2-match-[0-9]+$'), team_a text NOT NULL,team_b text NOT NULL,
  scheduled_at timestamptz NOT NULL, observed_at timestamptz NOT NULL DEFAULT now(), fact jsonb NOT NULL
    CHECK(jsonb_typeof(fact)='object'), prior numeric CHECK(prior>0 AND prior<1)
);
ALTER TABLE public.sevenx_cito_future ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sevenx_cito_future FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON public.sevenx_cito_future TO service_role;

CREATE OR REPLACE FUNCTION public.sevenx_record_cito_future(p_rows jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE n integer;
BEGIN
  IF (SELECT auth.jwt()->>'role') IS DISTINCT FROM 'service_role' OR jsonb_typeof(p_rows)<>'array' OR jsonb_array_length(p_rows)>200 THEN RETURN 0; END IF;
  INSERT INTO public.sevenx_cito_future(cito_id,team_a,team_b,scheduled_at,fact,prior)
  SELECT r.cito_id,r.team_a,r.team_b,r.scheduled_at,r.fact,
    CASE WHEN a.n>=3 AND b.n>=3 THEN greatest(.08,least(.92,.5+((a.w+1.0)/(a.n+2)-(b.w+1.0)/(b.n+2))/2)) END
  FROM jsonb_to_recordset(p_rows) r(cito_id text,team_a text,team_b text,scheduled_at timestamptz,fact jsonb)
  LEFT JOIN LATERAL (SELECT count(*) n,count(*) FILTER(WHERE winner=r.team_a) w FROM (
    SELECT h.winner FROM public.sevenx_cito_match_memory h WHERE r.team_a IN(h.team_a,h.team_b) AND h.ends_at<=now()-interval '24h'
      AND h.fetched_at<=now() ORDER BY h.ends_at DESC LIMIT 12) t) a ON true
  LEFT JOIN LATERAL (SELECT count(*) n,count(*) FILTER(WHERE winner=r.team_b) w FROM (
    SELECT h.winner FROM public.sevenx_cito_match_memory h WHERE r.team_b IN(h.team_a,h.team_b) AND h.ends_at<=now()-interval '24h'
      AND h.fetched_at<=now() ORDER BY h.ends_at DESC LIMIT 12) t) b ON true
  WHERE r.cito_id~'^cs2-match-[0-9]+$' AND r.scheduled_at>now() AND r.scheduled_at<=now()+interval '36 hours'
    AND r.team_a<>r.team_b
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;
REVOKE ALL ON FUNCTION public.sevenx_record_cito_future(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_record_cito_future(jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.sevenx_cito_training_input(p_offset integer DEFAULT 0)
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT jsonb_build_object('matchId',coalesce(s.id::text,p.cito_id),'team1Id',p.team_a,'team2Id',p.team_b,
    'mode','pre_match','phase','upcoming','features',jsonb_build_object('prior',p.prior),
    'featureVersion','sevenx-features-v1','capturedAt',extract(epoch FROM p.observed_at)*1000,
    'kickoffAt',extract(epoch FROM least(p.scheduled_at,r.starts_at))*1000,
    'resultObservedAt',extract(epoch FROM r.fetched_at)*1000,'winnerTeamId',r.winner)
  FROM public.sevenx_cito_future p JOIN public.sevenx_cito_match_memory r ON r.cito_id=p.cito_id
  LEFT JOIN public.external_ids e ON e.entity_type='match' AND e.source_id='cito' AND e.external_id=p.cito_id
  LEFT JOIN public.matches s ON s.id=e.entity_id
  WHERE p.prior IS NOT NULL AND p.observed_at<least(p.scheduled_at,r.starts_at)
    AND p.team_a IN(r.team_a,r.team_b) AND p.team_b IN(r.team_a,r.team_b)
    AND NOT coalesce((r.fact->>'isForfeit')::boolean,false) AND r.fetched_at<=now()-interval '24h'
  ORDER BY p.cito_id LIMIT 500 OFFSET greatest(0,p_offset);
$$;
REVOKE ALL ON FUNCTION public.sevenx_cito_training_input(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_cito_training_input(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.sevenx_save_cito_memory(p_rows jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE n integer;
BEGIN
  IF (SELECT auth.jwt()->>'role') IS DISTINCT FROM 'service_role' OR jsonb_typeof(p_rows)<>'array' OR jsonb_array_length(p_rows)>200 THEN RETURN 0; END IF;
  INSERT INTO public.sevenx_cito_match_memory AS previous(cito_id,team_a,team_b,winner,starts_at,ends_at,fact,maps,source_url)
  SELECT r.cito_id,r.team_a,r.team_b,r.winner,r.starts_at,r.ends_at,r.fact,r.maps,'https://api.citoapi.com/api/v1/cs2/matches/'||r.cito_id
  FROM jsonb_to_recordset(p_rows) r(cito_id text,team_a text,team_b text,winner text,starts_at timestamptz,ends_at timestamptz,fact jsonb,maps jsonb)
  WHERE r.cito_id~'^cs2-match-[0-9]+$' AND r.ends_at<=now() AND r.starts_at<=r.ends_at
  ON CONFLICT(cito_id) DO UPDATE SET team_a=EXCLUDED.team_a,team_b=EXCLUDED.team_b,winner=EXCLUDED.winner,
    starts_at=EXCLUDED.starts_at,ends_at=EXCLUDED.ends_at,fact=EXCLUDED.fact,maps=coalesce(EXCLUDED.maps,previous.maps),fetched_at=now()
  WHERE (previous.team_a,previous.team_b,previous.winner,previous.starts_at,previous.ends_at,previous.fact,previous.maps)
    IS DISTINCT FROM (EXCLUDED.team_a,EXCLUDED.team_b,EXCLUDED.winner,EXCLUDED.starts_at,EXCLUDED.ends_at,EXCLUDED.fact,coalesce(EXCLUDED.maps,previous.maps));
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;
REVOKE ALL ON FUNCTION public.sevenx_save_cito_memory(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_save_cito_memory(jsonb) TO service_role;

CREATE OR REPLACE FUNCTION native_7x.cito_team_memory(p_team text,p_before timestamptz)
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT jsonb_build_object('id',r.cito_id,'endsAt',r.ends_at,'won',r.winner=p_team,
    'opponent',CASE WHEN r.team_a=p_team THEN r.fact->>'team2Name' ELSE r.fact->>'team1Name' END,
    'event',r.fact->>'eventName','stage',r.fact->>'stageName','score1',r.fact->'score1','score2',r.fact->'score2',
    'resultType',r.fact->>'resultType','maps',r.maps IS NOT NULL,'source',r.source_url,
    'lineup',coalesce(players.lineup,'[]'::jsonb))
  FROM public.sevenx_cito_match_memory r
  LEFT JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object('id',d.id,'name',d.name) ORDER BY d.id) lineup FROM (
      SELECT DISTINCT ON (p->>'id') p->>'id' id,p->>'name' name
      FROM jsonb_array_elements(coalesce(r.maps,'[]'::jsonb)) m
      CROSS JOIN LATERAL jsonb_array_elements(coalesce(m->'lineup','[]'::jsonb)) p
      WHERE p->>'team'=p_team AND p->>'id' IS NOT NULL ORDER BY p->>'id'
    ) d
  ) players ON true
  WHERE (SELECT auth.jwt()->>'role')='service_role' AND p_team IN (r.team_a,r.team_b)
    AND r.ends_at<p_before AND r.fetched_at<=least(now(),p_before)
  ORDER BY r.ends_at DESC,r.cito_id LIMIT 12;
$$;
REVOKE ALL ON FUNCTION native_7x.cito_team_memory(text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION native_7x.cito_team_memory(text,timestamptz) TO service_role;
CREATE OR REPLACE FUNCTION public.sevenx_cito_team_memory(p_team text,p_before timestamptz)
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$ SELECT * FROM native_7x.cito_team_memory(p_team,p_before) $$;
REVOKE ALL ON FUNCTION public.sevenx_cito_team_memory(text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_cito_team_memory(text,timestamptz) TO service_role;

NOTIFY pgrst,'reload schema';
COMMIT;
