BEGIN;

CREATE TABLE IF NOT EXISTS native_7x.cito_scout_cache (
  kind text NOT NULL,
  subject text NOT NULL,
  payload jsonb,
  fetched_at timestamptz,
  retry_at timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('available','unavailable','retry')),
  PRIMARY KEY (kind,subject)
);
REVOKE ALL ON native_7x.cito_scout_cache FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.sevenx_cito_scout_queue(p_limit integer DEFAULT 16)
RETURNS TABLE(kind text,subject text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH fixtures AS MATERIALIZED (
   SELECT s.cito_id,coalesce(f.team_a,memo.team_a,ids_a.external_id) team_a,
          coalesce(f.team_b,memo.team_b,ids_b.external_id) team_b,
          coalesce(f.fact->>'eventId',memo.fact->>'eventId',detail.payload->>'eventId') event_id,
          m.scheduled_at,m.status,memo.maps
   FROM native_7x.cito_polymarket_scope s JOIN public.matches m ON m.id=s.match_id
   LEFT JOIN public.sevenx_cito_future f ON f.cito_id=s.cito_id
   LEFT JOIN public.sevenx_cito_match_memory memo ON memo.cito_id=s.cito_id
   LEFT JOIN native_7x.cito_scout_cache detail ON detail.kind='match' AND detail.subject=s.cito_id
   LEFT JOIN LATERAL (SELECT external_id FROM public.external_ids WHERE source_id='cito' AND entity_type='team'
      AND entity_id=m.team1_id ORDER BY external_id LIMIT 1) ids_a ON true
   LEFT JOIN LATERAL (SELECT external_id FROM public.external_ids WHERE source_id='cito' AND entity_type='team'
      AND entity_id=m.team2_id ORDER BY external_id LIMIT 1) ids_b ON true
   WHERE m.scheduled_at BETWEEN now()-interval '36 hours' AND now()+interval '18 hours'
     AND m.status IN ('upcoming','live','finished')
 ), teams AS MATERIALIZED (
   SELECT id,coalesce(min(scheduled_at) FILTER(WHERE status='upcoming'),min(scheduled_at)) scheduled_at FROM fixtures
   CROSS JOIN LATERAL (VALUES(team_a),(team_b)) t(id)
   WHERE status IN ('upcoming','live') AND id ~ '^cs2-team-[0-9]+$' GROUP BY id
 ), planned AS (
   SELECT 'match' kind,f.cito_id subject,0 priority,f.scheduled_at FROM fixtures f WHERE f.status IN ('upcoming','live')
   UNION ALL SELECT k.kind,t.id,k.priority,t.scheduled_at FROM teams t
     CROSS JOIN (VALUES ('team-maps',0),('roster',0),('trends',2),('roster-changes',2),('transfers',2)) k(kind,priority)
   UNION ALL SELECT k.kind,f.event_id,2,f.scheduled_at FROM fixtures f
     CROSS JOIN (VALUES ('participants'),('schedule'),('standings'),('bracket')) k(kind)
     WHERE f.event_id ~ '^cs2-event-[0-9]+$' AND f.status<>'finished'
   UNION ALL SELECT 'player-career',p->>'playerId',4,t.scheduled_at FROM teams t
     JOIN native_7x.cito_scout_cache roster ON roster.kind='roster' AND roster.subject=t.id AND roster.fetched_at>now()-interval '2 days'
     CROSS JOIN LATERAL jsonb_array_elements(roster.payload->'players') p
     WHERE p->>'playerId' ~ '^cs2-player-[0-9]+$'
   UNION ALL SELECT 'match-players',f.cito_id,3,f.scheduled_at FROM fixtures f WHERE f.status='finished'
   UNION ALL SELECT k.kind,f.cito_id||'-map-'||(map->>'slot'),3,f.scheduled_at FROM fixtures f
     CROSS JOIN LATERAL jsonb_array_elements(f.maps) map
     CROSS JOIN (VALUES ('game-stats'),('rounds'),('events'),('economy')) k(kind)
     WHERE f.status='finished' AND map->>'slot' ~ '^[1-5]$' AND coalesce(map->>'forfeit','false')='false'
   UNION ALL SELECT kind,'global',2,now() FROM (VALUES ('map-pool'),('pistols'),('opening'),('clutches'),('utility'),('transfers-global')) g(kind)
 ), due AS (
   SELECT p.kind,p.subject,min(p.priority) priority,min(p.scheduled_at) scheduled_at,c.retry_at
   FROM planned p LEFT JOIN native_7x.cito_scout_cache c ON c.kind=p.kind AND c.subject=p.subject
   WHERE c.retry_at IS NULL OR c.retry_at<=now()
   GROUP BY p.kind,p.subject,c.retry_at
 )
 SELECT d.kind,d.subject FROM due d WHERE (SELECT auth.jwt()->>'role')='service_role'
 ORDER BY row_number() OVER (PARTITION BY d.kind ORDER BY (d.scheduled_at<now()),d.retry_at NULLS FIRST,
     abs(extract(epoch FROM (d.scheduled_at-now()))),d.subject),d.priority,d.kind,d.subject
 LIMIT greatest(0,least(p_limit,24));
$$;
REVOKE ALL ON FUNCTION public.sevenx_cito_scout_queue(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_cito_scout_queue(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.sevenx_save_cito_scout(p_rows jsonb)
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path='' AS $$
 INSERT INTO native_7x.cito_scout_cache AS prev(kind,subject,payload,fetched_at,retry_at,status)
 SELECT r.kind,r.subject,r.payload,CASE WHEN r.payload IS NOT NULL THEN now() END,
        now()+make_interval(hours=>greatest(1,least(r.retry_hours,720))),r.status
 FROM jsonb_to_recordset(p_rows) r(kind text,subject text,payload jsonb,status text,retry_hours integer)
 WHERE (SELECT auth.jwt()->>'role')='service_role'
   AND r.kind IN ('match','team-maps','roster','trends','roster-changes','transfers','participants','schedule',
        'standings','bracket','transfers-global','player-career','match-players','game-stats','rounds','events','economy',
        'map-pool','pistols','opening','clutches','utility')
   AND r.subject ~ '^(global|cs2-(team|event|player|match)-[0-9]+(-map-[1-5])?)$'
   AND (r.payload IS NULL OR octet_length(r.payload::text)<180000)
 ON CONFLICT (kind,subject) DO UPDATE SET payload=coalesce(EXCLUDED.payload,prev.payload),
   fetched_at=coalesce(EXCLUDED.fetched_at,prev.fetched_at),retry_at=EXCLUDED.retry_at,status=EXCLUDED.status;
$$;
REVOKE ALL ON FUNCTION public.sevenx_save_cito_scout(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_save_cito_scout(jsonb) TO service_role;

CREATE OR REPLACE FUNCTION native_7x.cito_scout_subject(p_subject text,p_before timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_object_agg(x.kind,jsonb_build_object('at',x.fetched_at,'data',x.payload))
 FROM native_7x.cito_scout_cache x
 WHERE x.subject=p_subject AND x.payload IS NOT NULL
   AND x.fetched_at BETWEEN p_before-interval '2 days' AND p_before;
$$;
REVOKE ALL ON FUNCTION native_7x.cito_scout_subject(text,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

NOTIFY pgrst,'reload schema';
COMMIT;
