BEGIN;

CREATE TABLE IF NOT EXISTS native_7x.cito_broadcasts (
  match_id uuid PRIMARY KEY REFERENCES native_7x.cito_polymarket_scope(match_id),
  streams jsonb NOT NULL CHECK(jsonb_typeof(streams)='array'),
  fetched_at timestamptz NOT NULL
);
ALTER TABLE native_7x.cito_broadcasts ADD COLUMN IF NOT EXISTS catalog text NOT NULL DEFAULT 'legacy';
ALTER TABLE native_7x.cito_broadcasts ADD COLUMN IF NOT EXISTS refresh_requested_at timestamptz;
ALTER TABLE native_7x.cito_broadcasts ADD COLUMN IF NOT EXISTS refresh_claimed_at timestamptz;
ALTER TABLE native_7x.cito_broadcasts ADD COLUMN IF NOT EXISTS refresh_failed_at timestamptz;
CREATE INDEX IF NOT EXISTS cito_broadcasts_refresh_pending
  ON native_7x.cito_broadcasts(refresh_requested_at)
  WHERE refresh_requested_at > fetched_at AND refresh_failed_at IS NULL;
CREATE TABLE IF NOT EXISTS native_7x.cito_portraits (
  cito_id text PRIMARY KEY CHECK(cito_id ~ '^cs2-player-[0-9]+$'),
  image_url text,
  fetched_at timestamptz NOT NULL
);
ALTER TABLE native_7x.cito_broadcasts ENABLE ROW LEVEL SECURITY;
ALTER TABLE native_7x.cito_portraits ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.sevenx_cito_pending_art()
RETURNS TABLE(team_id uuid,remote_url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT art.team_id,art.remote_url FROM native_7x.cito_team_art art
  WHERE auth.jwt()->>'role'='service_role' AND art.file_name IS NULL
    AND EXISTS(SELECT 1 FROM native_7x.cito_polymarket_scope s JOIN public.matches m ON m.id=s.match_id
      WHERE s.verified_at>now()-interval '30 minutes' AND art.team_id IN(m.team1_id,m.team2_id))
  LIMIT 60;
$$;
CREATE OR REPLACE FUNCTION public.sevenx_cito_save_art(team uuid,url text,asset text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  UPDATE native_7x.cito_team_art SET file_name=asset
  WHERE auth.jwt()->>'role'='service_role' AND team_id=team AND remote_url=url
    AND asset ~ '^[a-f0-9]{64}[.]png$';
$$;
REVOKE ALL ON FUNCTION public.sevenx_cito_pending_art(),public.sevenx_cito_save_art(uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_cito_pending_art(),public.sevenx_cito_save_art(uuid,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.sevenx_cito_room_work()
RETURNS TABLE (match_ids jsonb, player_ids jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT
  COALESCE((SELECT jsonb_agg(ids.cito_id) FROM (
    SELECT s.cito_id
    FROM native_7x.cito_polymarket_scope s JOIN public.matches m ON m.id=s.match_id
    LEFT JOIN native_7x.cito_broadcasts b ON b.match_id=m.id
    WHERE s.verified_at>now()-interval '30 minutes' AND m.status IN ('live','upcoming')
      AND m.scheduled_at BETWEEN now()-interval '5 hours' AND now()+interval '45 minutes'
      AND (b.match_id IS NULL OR b.catalog<>'dust2' OR b.fetched_at < now()-interval '3 minutes')
    ORDER BY (m.status='live') DESC,b.fetched_at NULLS FIRST,m.scheduled_at LIMIT 6
  ) ids),'[]'::jsonb),
  COALESCE((SELECT jsonb_agg(ids.cito_id) FROM (
    SELECT DISTINCT player->>'id' AS cito_id
    FROM native_7x.cito_live_players p JOIN public.matches m ON m.id=p.match_id
    CROSS JOIN LATERAL jsonb_array_elements(p.players) player
    LEFT JOIN native_7x.cito_portraits photo ON photo.cito_id=player->>'id'
    WHERE p.captured_at>now()-interval '15 minutes' AND m.status IN ('upcoming','live')
      AND player->>'id' ~ '^cs2-player-[0-9]+$'
      AND (photo.cito_id IS NULL OR photo.fetched_at<now()-interval '7 days')
    LIMIT 50
  ) ids),'[]'::jsonb)
  WHERE auth.jwt()->>'role'='service_role';
$$;

CREATE OR REPLACE FUNCTION public.sevenx_cito_receive_broadcasts(cito_match text, entries jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  INSERT INTO native_7x.cito_broadcasts(match_id,streams,fetched_at,catalog)
  SELECT s.match_id,entries,now(),'dust2' FROM native_7x.cito_polymarket_scope s
  WHERE auth.jwt()->>'role'='service_role' AND s.cito_id=cito_match
    AND s.verified_at>now()-interval '30 minutes' AND jsonb_array_length(entries)<=40
  ON CONFLICT(match_id) DO UPDATE SET streams=EXCLUDED.streams,fetched_at=EXCLUDED.fetched_at,catalog=EXCLUDED.catalog;
$$;

CREATE OR REPLACE FUNCTION public.sevenx_streams_status(fixture uuid)
RETURNS TABLE(status text, streams jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM native_7x.enforce_approval();
  RETURN QUERY SELECT
    CASE WHEN b.catalog='dust2' AND b.fetched_at >= COALESCE(b.refresh_requested_at,'-infinity')
                AND b.fetched_at>now()-interval '10 minutes' THEN 'ready'
         WHEN b.refresh_failed_at IS NULL AND b.refresh_requested_at>now()-interval '12 seconds'
                THEN 'pending'
         ELSE 'unavailable' END,
    CASE WHEN b.catalog='dust2' AND b.fetched_at>now()-interval '10 minutes' THEN b.streams
         ELSE '[]'::jsonb END
  FROM native_7x.cito_polymarket_scope s JOIN public.matches m ON m.id=s.match_id
  LEFT JOIN native_7x.cito_broadcasts b ON b.match_id=s.match_id
  WHERE s.match_id=fixture AND s.verified_at>now()-interval '30 minutes' AND m.status IN ('live','upcoming');
END;
$$;

CREATE OR REPLACE FUNCTION public.sevenx_streams_refresh(fixture uuid)
RETURNS TABLE(status text, streams jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM native_7x.enforce_approval();
  INSERT INTO native_7x.cito_broadcasts AS existing(match_id,streams,fetched_at,refresh_requested_at)
  SELECT s.match_id,'[]'::jsonb,'-infinity',now()
  FROM native_7x.cito_polymarket_scope s JOIN public.matches m ON m.id=s.match_id
  WHERE s.match_id=fixture AND s.verified_at>now()-interval '30 minutes' AND m.status IN ('live','upcoming')
  ON CONFLICT(match_id) DO UPDATE SET refresh_requested_at=EXCLUDED.refresh_requested_at,
        refresh_claimed_at=NULL,refresh_failed_at=NULL
  WHERE (existing.refresh_requested_at IS NULL OR existing.refresh_requested_at<=now()-interval '12 seconds')
    AND (existing.catalog<>'dust2' OR existing.fetched_at<=now()-interval '8 seconds');
  RETURN QUERY SELECT state.status,state.streams FROM public.sevenx_streams_status(fixture) state;
END;
$$;

CREATE OR REPLACE FUNCTION public.sevenx_cito_take_streams(capacity integer)
RETURNS TABLE(cito_id text, requested_at timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  WITH pending AS (
    SELECT b.match_id,s.cito_id
    FROM native_7x.cito_broadcasts b
    JOIN native_7x.cito_polymarket_scope s ON s.match_id=b.match_id
    JOIN public.matches m ON m.id=s.match_id
    WHERE auth.jwt()->>'role'='service_role'
      AND b.refresh_requested_at>b.fetched_at AND b.refresh_failed_at IS NULL
      AND b.refresh_requested_at>now()-interval '12 seconds'
      AND (b.refresh_claimed_at IS NULL OR b.refresh_claimed_at<=now()-interval '8 seconds')
      AND s.verified_at>now()-interval '30 minutes' AND m.status IN ('live','upcoming')
    ORDER BY b.refresh_requested_at
    LIMIT greatest(0, least(capacity,4))
    FOR UPDATE OF b SKIP LOCKED
  )
  UPDATE native_7x.cito_broadcasts b SET refresh_claimed_at=now()
  FROM pending p WHERE p.match_id=b.match_id
  RETURNING p.cito_id,b.refresh_requested_at;
$$;

CREATE OR REPLACE FUNCTION public.sevenx_cito_fail_streams(cito_match text,requested_at timestamptz)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  UPDATE native_7x.cito_broadcasts b SET refresh_failed_at=now()
  FROM native_7x.cito_polymarket_scope s
  WHERE auth.jwt()->>'role'='service_role' AND s.cito_id=cito_match AND s.match_id=b.match_id
    AND b.refresh_requested_at=requested_at AND b.fetched_at<requested_at;
$$;

REVOKE ALL ON FUNCTION public.sevenx_streams_refresh(uuid),public.sevenx_streams_status(uuid),
  public.sevenx_cito_take_streams(integer),public.sevenx_cito_fail_streams(text,timestamptz)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_streams_refresh(uuid),public.sevenx_streams_status(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_cito_take_streams(integer),public.sevenx_cito_fail_streams(text,timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.sevenx_cito_receive_portraits(entries jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  INSERT INTO native_7x.cito_portraits(cito_id,image_url,fetched_at)
  SELECT item.id,item.url,now() FROM jsonb_to_recordset(entries) item(id text,url text)
  WHERE auth.jwt()->>'role'='service_role' AND jsonb_array_length(entries)<=50
    AND item.id ~ '^cs2-player-[0-9]+$'
    AND (item.url IS NULL OR item.url ~ '^https://api[.]citoapi[.]com/(img/m/|api/v1/public/images/)')
  ON CONFLICT(cito_id) DO UPDATE SET image_url=EXCLUDED.image_url,fetched_at=EXCLUDED.fetched_at;
$$;

CREATE OR REPLACE FUNCTION public.sevenx_cito_receive_match_facts(entries jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  INSERT INTO native_7x.cito_room_match_facts AS current_facts(match_id,series1,series2,logo_a,logo_b,checked_at)
  SELECT s.match_id,
    CASE WHEN s.provider_swapped THEN r.score2 ELSE r.score1 END,
    CASE WHEN s.provider_swapped THEN r.score1 ELSE r.score2 END,
    CASE WHEN s.provider_swapped THEN r.logo2 ELSE r.logo1 END,
    CASE WHEN s.provider_swapped THEN r.logo1 ELSE r.logo2 END,now()
  FROM jsonb_to_recordset(entries) r(id text,score1 integer,score2 integer,logo1 text,logo2 text)
    JOIN native_7x.cito_polymarket_scope s ON s.cito_id=r.id
  WHERE auth.jwt()->>'role'='service_role' AND jsonb_array_length(entries)<=60
    AND s.verified_at>now()-interval '30 minutes'
    AND (r.logo1 IS NULL OR r.logo1 ~ '^https://api[.]citoapi[.]com/(img/m/|api/v1/public/images/)')
    AND (r.logo2 IS NULL OR r.logo2 ~ '^https://api[.]citoapi[.]com/(img/m/|api/v1/public/images/)')
  ON CONFLICT(match_id) DO UPDATE
  SET series1=COALESCE(EXCLUDED.series1,current_facts.series1),series2=COALESCE(EXCLUDED.series2,current_facts.series2),
      logo_a=COALESCE(EXCLUDED.logo_a,current_facts.logo_a),logo_b=COALESCE(EXCLUDED.logo_b,current_facts.logo_b),
      checked_at=EXCLUDED.checked_at
  WHERE (COALESCE(EXCLUDED.series1,current_facts.series1),COALESCE(EXCLUDED.series2,current_facts.series2),
      COALESCE(EXCLUDED.logo_a,current_facts.logo_a),COALESCE(EXCLUDED.logo_b,current_facts.logo_b))
      IS DISTINCT FROM (current_facts.series1,current_facts.series2,current_facts.logo_a,current_facts.logo_b);
$$;

DROP FUNCTION IF EXISTS public.sevenx_cito_match_room(uuid);
CREATE FUNCTION public.sevenx_cito_match_room(fixture uuid)
RETURNS TABLE (streams jsonb, portraits jsonb, team_a jsonb, team_b jsonb, head_to_head jsonb, map_form jsonb,
  logo_a text, logo_b text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM native_7x.enforce_approval();
  RETURN QUERY
    WITH chosen AS (
      SELECT m.* FROM native_7x.cito_polymarket_scope s JOIN public.matches m ON m.id=s.match_id
      WHERE m.id=fixture AND s.verified_at>now()-interval '45 minutes'
    ), series AS (
      SELECT m.id,m.scheduled_at,m.team1_id,m.team2_id,m.team1_score,m.team2_score,m.winner_team_id,
        t1.name AS home,t2.name AS away,t.name AS tournament
      FROM chosen c JOIN public.matches m ON m.scheduled_at<c.scheduled_at AND m.status='finished'
         AND m.winner_team_id IS NOT NULL AND m.team1_score IS NOT NULL AND m.team2_score IS NOT NULL
         AND (m.team1_id IN (c.team1_id,c.team2_id) OR m.team2_id IN (c.team1_id,c.team2_id))
      JOIN public.teams t1 ON t1.id=m.team1_id JOIN public.teams t2 ON t2.id=m.team2_id
      LEFT JOIN public.tournaments t ON t.id=m.tournament_id
    ), official_maps AS (
      SELECT d.display_name AS map_name,
        count(*) FILTER(WHERE c.team1_id IN(s.team1_id,s.team2_id)) AS a_total,
        count(*) FILTER(WHERE g.winner_team_id=c.team1_id) AS a_wins,
        count(*) FILTER(WHERE c.team2_id IN(s.team1_id,s.team2_id)) AS b_total,
        count(*) FILTER(WHERE g.winner_team_id=c.team2_id) AS b_wins
      FROM chosen c JOIN series s ON s.scheduled_at>=c.scheduled_at-interval '90 days'
      JOIN public.match_maps g ON g.match_id=s.id JOIN public.maps d ON d.id=g.map_id
      WHERE g.winner_team_id IS NOT NULL AND g.team1_score IS NOT NULL AND g.team2_score IS NOT NULL
      GROUP BY d.display_name
    ), archive_refs AS (
      SELECT c.scheduled_at, lower(t1.name) AS a, lower(t2.name) AS b
      FROM chosen c JOIN public.teams t1 ON t1.id=c.team1_id JOIN public.teams t2 ON t2.id=c.team2_id
    ), archive_maps AS (
      SELECT l.map_name,
        count(*) FILTER(WHERE refs.a IN(lower(l.team1_name),lower(l.team2_name))) AS a_total,
        count(*) FILTER(WHERE (refs.a=lower(l.team1_name) AND l.score1>l.score2) OR
                              (refs.a=lower(l.team2_name) AND l.score2>l.score1)) AS a_wins,
        count(*) FILTER(WHERE refs.b IN(lower(l.team1_name),lower(l.team2_name))) AS b_total,
        count(*) FILTER(WHERE (refs.b=lower(l.team1_name) AND l.score1>l.score2) OR
                              (refs.b=lower(l.team2_name) AND l.score2>l.score1)) AS b_wins
      FROM archive_refs refs JOIN public.liquipedia_map_results l ON l.played_at<refs.scheduled_at
         AND l.played_at>=refs.scheduled_at-interval '90 days'
         AND (lower(l.team1_name) IN (refs.a,refs.b) OR lower(l.team2_name) IN (refs.a,refs.b))
      WHERE l.score1<>l.score2
      GROUP BY l.map_name
    )
    SELECT COALESCE(b.streams,'[]'::jsonb), COALESCE((
        SELECT jsonb_agg(DISTINCT jsonb_build_object('id',photo.cito_id,'url',photo.image_url))
        FROM native_7x.cito_live_players p CROSS JOIN LATERAL jsonb_array_elements(p.players) player
        JOIN native_7x.cito_portraits photo ON photo.cito_id=player->>'id'
        WHERE p.match_id=c.id AND photo.image_url IS NOT NULL),'[]'::jsonb),
      COALESCE((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.scheduled_at DESC) FROM (
        SELECT s.scheduled_at,s.tournament,(s.winner_team_id=c.team1_id) AS won,
          CASE WHEN s.team1_id=c.team1_id THEN s.away ELSE s.home END AS opponent,
          CASE WHEN s.team1_id=c.team1_id THEN s.team1_score ELSE s.team2_score END AS maps_for,
          CASE WHEN s.team1_id=c.team1_id THEN s.team2_score ELSE s.team1_score END AS maps_against
        FROM series s WHERE c.team1_id IN (s.team1_id,s.team2_id) ORDER BY s.scheduled_at DESC,s.id LIMIT 10) a),'[]'::jsonb),
      COALESCE((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.scheduled_at DESC) FROM (
        SELECT s.scheduled_at,s.tournament,(s.winner_team_id=c.team2_id) AS won,
          CASE WHEN s.team1_id=c.team2_id THEN s.away ELSE s.home END AS opponent,
          CASE WHEN s.team1_id=c.team2_id THEN s.team1_score ELSE s.team2_score END AS maps_for,
          CASE WHEN s.team1_id=c.team2_id THEN s.team2_score ELSE s.team1_score END AS maps_against
        FROM series s WHERE c.team2_id IN (s.team1_id,s.team2_id) ORDER BY s.scheduled_at DESC,s.id LIMIT 10) a),'[]'::jsonb),
      COALESCE((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.scheduled_at DESC) FROM (
        SELECT s.scheduled_at,s.tournament,s.home,s.away,s.team1_score,s.team2_score
        FROM series s WHERE c.team1_id IN(s.team1_id,s.team2_id) AND c.team2_id IN(s.team1_id,s.team2_id)
        ORDER BY s.scheduled_at DESC,s.id LIMIT 10) a),'[]'::jsonb),
      COALESCE((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.map_name) FROM (
        SELECT COALESCE(o.map_name,l.map_name) AS map_name,
          CASE WHEN COALESCE(o.a_total,0)>0 THEN o.a_total ELSE l.a_total END AS a_total,
          CASE WHEN COALESCE(o.a_total,0)>0 THEN o.a_wins ELSE l.a_wins END AS a_wins,
          CASE WHEN COALESCE(o.b_total,0)>0 THEN o.b_total ELSE l.b_total END AS b_total,
          CASE WHEN COALESCE(o.b_total,0)>0 THEN o.b_wins ELSE l.b_wins END AS b_wins
        FROM official_maps o FULL JOIN archive_maps l ON o.map_name=l.map_name) a),'[]'::jsonb),
      f.logo_a,f.logo_b
    FROM chosen c LEFT JOIN native_7x.cito_broadcasts b ON b.match_id=c.id
      AND b.catalog='dust2' AND b.fetched_at>now()-interval '10 minutes'
      AND b.fetched_at>now()-interval '3 hours'
    LEFT JOIN native_7x.cito_room_match_facts f ON f.match_id=c.id;
END;
$$;

REVOKE ALL ON FUNCTION public.sevenx_cito_room_work(), public.sevenx_cito_receive_broadcasts(text,jsonb),
  public.sevenx_cito_receive_portraits(jsonb),public.sevenx_cito_match_room(uuid),
  public.sevenx_cito_receive_match_facts(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_cito_room_work(),public.sevenx_cito_receive_broadcasts(text,jsonb),
  public.sevenx_cito_receive_portraits(jsonb),public.sevenx_cito_receive_match_facts(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.sevenx_cito_match_room(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.sevenx_cito_recent_results()
RETURNS TABLE(scheduled_at timestamptz,team1_score integer,team2_score integer,
  a jsonb,b jsonb,logo1 text,logo2 text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM native_7x.enforce_approval();
  RETURN QUERY SELECT m.scheduled_at,m.team1_score::integer,m.team2_score::integer,
    jsonb_build_object('name',team_a.name),jsonb_build_object('name',team_b.name),art_a.file_name,art_b.file_name
  FROM public.matches m
  JOIN public.teams team_a ON team_a.id=m.team1_id
  JOIN public.teams team_b ON team_b.id=m.team2_id
  LEFT JOIN native_7x.cito_team_art art_a ON art_a.team_id=team_a.id
  LEFT JOIN native_7x.cito_team_art art_b ON art_b.team_id=team_b.id
  WHERE m.status='finished'
  ORDER BY m.scheduled_at DESC NULLS LAST,m.id DESC LIMIT 100;
END;
$$;
REVOKE ALL ON FUNCTION public.sevenx_cito_recent_results() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_cito_recent_results() TO authenticated;
COMMIT;
NOTIFY pgrst,'reload schema';
