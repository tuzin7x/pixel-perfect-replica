BEGIN;

CREATE TABLE IF NOT EXISTS native_7x.cito_live_state (
  match_id uuid PRIMARY KEY REFERENCES native_7x.cito_polymarket_scope(match_id),
  map_name text,
  current_round integer CHECK (current_round BETWEEN 0 AND 200),
  round1 integer CHECK (round1 BETWEEN 0 AND 200),
  round2 integer CHECK (round2 BETWEEN 0 AND 200),
  bomb_planted boolean,
  captured_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS native_7x.cito_room_match_facts (
  match_id uuid PRIMARY KEY REFERENCES native_7x.cito_polymarket_scope(match_id),
  series1 integer CHECK (series1 BETWEEN 0 AND 5),
  series2 integer CHECK (series2 BETWEEN 0 AND 5),
  logo_a text,
  logo_b text,
  checked_at timestamptz NOT NULL
);
ALTER TABLE native_7x.cito_room_match_facts ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE TRIGGER sevenx_native_event AFTER INSERT OR UPDATE ON native_7x.cito_room_match_facts
  FOR EACH ROW EXECUTE FUNCTION native_7x.publish_change();
ALTER TABLE native_7x.cito_live_state ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE TRIGGER sevenx_native_event AFTER INSERT OR UPDATE ON native_7x.cito_live_state
  FOR EACH STATEMENT EXECUTE FUNCTION native_7x.publish_change();

CREATE TABLE IF NOT EXISTS native_7x.cito_live_players (
  match_id uuid PRIMARY KEY REFERENCES native_7x.cito_polymarket_scope(match_id),
  map_name text NOT NULL,
  current_round integer NOT NULL CHECK (current_round BETWEEN 0 AND 200),
  players jsonb NOT NULL CHECK (jsonb_typeof(players)='array' AND jsonb_array_length(players)<=20),
  captured_at timestamptz NOT NULL
);
ALTER TABLE native_7x.cito_live_players ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE TRIGGER sevenx_native_event AFTER INSERT OR UPDATE ON native_7x.cito_live_players
  FOR EACH STATEMENT EXECUTE FUNCTION native_7x.publish_change();

CREATE TABLE IF NOT EXISTS native_7x.cito_live_odds (
  match_id uuid NOT NULL REFERENCES native_7x.cito_polymarket_scope(match_id),
  market text NOT NULL CHECK (market ~ '^(h2h|map_h2h_[1-5])$'),
  provider text NOT NULL,
  team1_odds numeric CHECK (team1_odds>1 AND team1_odds<=1000),
  team2_odds numeric CHECK (team2_odds>1 AND team2_odds<=1000),
  market_status text NOT NULL CHECK (market_status IN ('open','suspended','closed')),
  source_at timestamptz NOT NULL,
  PRIMARY KEY(match_id,market,provider)
);
ALTER TABLE native_7x.cito_live_odds ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE TRIGGER sevenx_native_event AFTER INSERT OR UPDATE ON native_7x.cito_live_odds
  FOR EACH STATEMENT EXECUTE FUNCTION native_7x.publish_change();

CREATE OR REPLACE FUNCTION public.sevenx_cito_live_rooms()
RETURNS TABLE (cito_id text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT s.cito_id FROM native_7x.cito_polymarket_scope s JOIN public.matches m ON m.id=s.match_id
  WHERE auth.jwt() ->> 'role' = 'service_role' AND m.status IN ('live','upcoming')
    AND s.verified_at > now()-interval '30 minutes'
    AND m.scheduled_at BETWEEN now()-interval '8 hours' AND now()+interval '36 hours'
  ORDER BY (m.status='live') DESC,m.scheduled_at,s.cito_id LIMIT 32;
$$;

CREATE OR REPLACE FUNCTION public.sevenx_cito_receive_live(cito_match text, captured timestamptz,
  map_name text, current_round integer, score1 integer, score2 integer, bomb boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE scope native_7x.cito_polymarket_scope%ROWTYPE;
BEGIN
  IF auth.jwt() ->> 'role' IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Canal Cito exclusivo do backend do 7x' USING ERRCODE='42501';
  END IF;
  SELECT s.* INTO scope FROM native_7x.cito_polymarket_scope s JOIN public.matches m ON m.id=s.match_id
    WHERE s.cito_id=cito_match AND m.status IN ('upcoming','live') AND s.verified_at>now()-interval '30 minutes';
  IF NOT FOUND OR captured IS NULL OR captured>now()+interval '1 minute'
    OR captured<now()-interval '20 minutes' OR current_round IS NULL
    OR score1 IS NULL OR score2 IS NULL OR map_name IS NULL THEN RETURN false;
  END IF;
  INSERT INTO native_7x.cito_live_state AS state(match_id,map_name,current_round,round1,round2,bomb_planted,captured_at)
  VALUES (scope.match_id,left(map_name,40),current_round,
     CASE WHEN scope.provider_swapped THEN score2 ELSE score1 END,
     CASE WHEN scope.provider_swapped THEN score1 ELSE score2 END,bomb,captured)
  ON CONFLICT ON CONSTRAINT cito_live_state_pkey DO UPDATE SET map_name=EXCLUDED.map_name,current_round=EXCLUDED.current_round,
     round1=EXCLUDED.round1,round2=EXCLUDED.round2,bomb_planted=EXCLUDED.bomb_planted,captured_at=EXCLUDED.captured_at
  WHERE EXCLUDED.captured_at>state.captured_at;
  IF NOT FOUND THEN RETURN false; END IF;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.sevenx_cito_live_board()
RETURNS TABLE (team1 text, team2 text, map_name text, current_round integer, round1 integer, round2 integer,
  bomb_planted boolean, captured_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM native_7x.enforce_approval();
  RETURN QUERY SELECT a.name,b.name,l.map_name,l.current_round,l.round1,l.round2,l.bomb_planted,l.captured_at
    FROM native_7x.cito_live_state l JOIN public.matches m ON m.id=l.match_id
    JOIN public.teams a ON a.id=m.team1_id JOIN public.teams b ON b.id=m.team2_id
    WHERE m.status='live' AND l.captured_at>now()-interval '20 minutes'
    ORDER BY l.captured_at DESC LIMIT 40;
END;
$$;

CREATE OR REPLACE FUNCTION public.sevenx_cito_receive_players(cito_match text, captured timestamptz,
  stage_map text, stage_round integer, roster jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE scoped uuid;
BEGIN
  IF auth.jwt() ->> 'role' IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Canal Cito exclusivo do backend do 7x' USING ERRCODE='42501';
  END IF;
  IF captured IS NULL OR captured>now()+interval '1 minute' OR captured<now()-interval '20 minutes'
     OR stage_map IS NULL OR stage_round NOT BETWEEN 0 AND 200 OR COALESCE(jsonb_array_length(roster),0) NOT BETWEEN 1 AND 20
     THEN RETURN false; END IF;
  SELECT s.match_id INTO scoped FROM native_7x.cito_polymarket_scope s JOIN public.matches m ON m.id=s.match_id
    WHERE s.cito_id=cito_match AND m.status IN ('upcoming','live') AND s.verified_at>now()-interval '30 minutes';
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO native_7x.cito_live_players AS current_state(match_id,map_name,current_round,players,captured_at)
    VALUES(scoped,left(stage_map,40),stage_round,roster,captured)
    ON CONFLICT ON CONSTRAINT cito_live_players_pkey DO UPDATE
      SET map_name=EXCLUDED.map_name,current_round=EXCLUDED.current_round,players=EXCLUDED.players,captured_at=EXCLUDED.captured_at
      WHERE EXCLUDED.captured_at>current_state.captured_at;
  IF NOT FOUND THEN RETURN false; END IF;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.sevenx_cito_players_board()
RETURNS TABLE (fixture text, map_name text, current_round integer, nickname text, side text, alive boolean,
  hp integer, kills integer, deaths integer, assists integer, money integer, weapon text, captured_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM native_7x.enforce_approval();
  RETURN QUERY
  SELECT a.name || ' × ' || b.name, l.map_name,l.current_round,p.nickname,p.side,p.alive,p.hp,p.kills,p.deaths,p.assists,
    p.money,p.weapon,l.captured_at
  FROM native_7x.cito_live_players l JOIN public.matches m ON m.id=l.match_id
  JOIN public.teams a ON a.id=m.team1_id JOIN public.teams b ON b.id=m.team2_id
  CROSS JOIN LATERAL jsonb_to_recordset(l.players) AS p(nickname text,team_id text,side text,alive boolean,
    hp integer,kills integer,deaths integer,assists integer,money integer,weapon text)
  WHERE m.status='live' AND l.captured_at>now()-interval '20 minutes'
  ORDER BY l.captured_at DESC,m.id,p.team_id,p.nickname LIMIT 640;
END;
$$;

CREATE OR REPLACE FUNCTION public.sevenx_cito_receive_odds(cito_match text, captured timestamptz, market_key text,
  provider_key text, price1 numeric, price2 numeric, quote_status text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE scope native_7x.cito_polymarket_scope%ROWTYPE;
BEGIN
  IF auth.jwt() ->> 'role' IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Canal Cito exclusivo do backend do 7x' USING ERRCODE='42501';
  END IF;
  IF captured IS NULL OR captured>now()+interval '1 minute' OR captured<now()-interval '20 minutes'
    OR market_key !~ '^(h2h|map_h2h_[1-5])$' OR provider_key !~ '^[a-z0-9_]{1,36}$'
    OR quote_status NOT IN ('open','suspended','closed') THEN RETURN false; END IF;
  SELECT s.* INTO scope FROM native_7x.cito_polymarket_scope s JOIN public.matches m ON m.id=s.match_id
    WHERE s.cito_id=cito_match AND m.status IN ('upcoming','live') AND s.verified_at>now()-interval '30 minutes';
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO native_7x.cito_live_odds AS old_quote(match_id,market,provider,team1_odds,team2_odds,market_status,source_at)
  VALUES(scope.match_id,market_key,provider_key,CASE WHEN scope.provider_swapped THEN price2 ELSE price1 END,
    CASE WHEN scope.provider_swapped THEN price1 ELSE price2 END,quote_status,captured)
  ON CONFLICT ON CONSTRAINT cito_live_odds_pkey DO UPDATE SET team1_odds=EXCLUDED.team1_odds,team2_odds=EXCLUDED.team2_odds,
    market_status=EXCLUDED.market_status,source_at=EXCLUDED.source_at WHERE EXCLUDED.source_at>old_quote.source_at;
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.sevenx_cito_odds_board()
RETURNS TABLE (team1 text,team2 text,market text,provider text,team1_odds numeric,team2_odds numeric,
  market_status text,source_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM native_7x.enforce_approval();
  RETURN QUERY
  SELECT a.name,b.name, CASE WHEN l.market='h2h' THEN 'Série' ELSE 'Mapa ' || right(l.market,1) END,
    CASE WHEN l.provider='cito' THEN 'Cito · fonte não informada' ELSE l.provider END,
    l.team1_odds,l.team2_odds,l.market_status,l.source_at
  FROM native_7x.cito_live_odds l JOIN public.matches m ON m.id=l.match_id
  JOIN public.teams a ON a.id=m.team1_id JOIN public.teams b ON b.id=m.team2_id
  WHERE m.status='live' AND l.source_at>now()-interval '20 minutes'
  ORDER BY l.source_at DESC,m.id,l.market,l.provider LIMIT 240;
END;
$$;
REVOKE ALL ON FUNCTION public.sevenx_cito_live_rooms(), public.sevenx_cito_receive_live(text,timestamptz,text,integer,integer,integer,boolean),
  public.sevenx_cito_live_board(), public.sevenx_cito_receive_players(text,timestamptz,text,integer,jsonb),
  public.sevenx_cito_players_board(), public.sevenx_cito_receive_odds(text,timestamptz,text,text,numeric,numeric,text),
  public.sevenx_cito_odds_board() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_cito_live_rooms(), public.sevenx_cito_receive_live(text,timestamptz,text,integer,integer,integer,boolean),
  public.sevenx_cito_receive_players(text,timestamptz,text,integer,jsonb),
  public.sevenx_cito_receive_odds(text,timestamptz,text,text,numeric,numeric,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.sevenx_cito_live_board(), public.sevenx_cito_players_board(),
  public.sevenx_cito_odds_board() TO authenticated;

CREATE TABLE IF NOT EXISTS native_7x.cito_team_rank (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  ranking_date date NOT NULL,
  roster jsonb NOT NULL CHECK (jsonb_typeof(roster)='array')
);
ALTER TABLE native_7x.cito_team_rank ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE TRIGGER sevenx_native_event AFTER INSERT OR UPDATE ON native_7x.cito_team_rank
  FOR EACH ROW EXECUTE FUNCTION native_7x.publish_change();

CREATE OR REPLACE FUNCTION public.sevenx_cito_receive_ranking(edition date, roster jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.jwt() ->> 'role' IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Canal Cito exclusivo do backend do 7x' USING ERRCODE='42501';
  END IF;
  IF edition IS NULL OR edition > CURRENT_DATE+1 OR NOT (jsonb_array_length(roster) BETWEEN 10 AND 400) THEN RETURN false; END IF;
  INSERT INTO native_7x.cito_team_rank AS current_edition(ranking_date,roster) VALUES (edition,roster)
  ON CONFLICT(singleton) DO UPDATE SET ranking_date=EXCLUDED.ranking_date, roster=EXCLUDED.roster
    WHERE EXCLUDED.ranking_date>=current_edition.ranking_date
    AND (EXCLUDED.ranking_date,EXCLUDED.roster) IS DISTINCT FROM (current_edition.ranking_date,current_edition.roster);
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.sevenx_cito_ranking()
RETURNS TABLE (name text, rank_position integer, ranking_date date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM native_7x.enforce_approval();
  RETURN QUERY SELECT COALESCE(t.name, r.name), r."position", c.ranking_date
  FROM native_7x.cito_team_rank c
    CROSS JOIN LATERAL jsonb_to_recordset(c.roster) r(name text,"position" integer,cito_id text)
    LEFT JOIN public.external_ids e ON e.source_id='cito' AND e.entity_type='team' AND e.external_id=r.cito_id
    LEFT JOIN public.teams t ON t.id=e.entity_id
  ORDER BY r."position";
END;
$$;

CREATE OR REPLACE FUNCTION public.sevenx_cito_match_board()
RETURNS TABLE (id uuid, team1 text, team2 text, tournament text, status text, scheduled_at timestamptz,
  series1 integer, series2 integer, map_name text, current_round integer, round1 integer, round2 integer,
  bomb_planted boolean, captured_at timestamptz, players_at timestamptz, players jsonb, odds jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM native_7x.enforce_approval();
  RETURN QUERY
  SELECT m.id,a.name,b.name,t.name,CASE WHEN l.match_id IS NOT NULL OR p.match_id IS NOT NULL THEN 'live' ELSE m.status::text END,
    m.scheduled_at,COALESCE(f.series1,m.team1_score::integer),COALESCE(f.series2,m.team2_score::integer),
    l.map_name,l.current_round,l.round1,l.round2,l.bomb_planted,l.captured_at,
    p.captured_at,
    COALESCE((SELECT jsonb_agg(player || jsonb_build_object('team', CASE player->>'team_id'
       WHEN ea.external_id THEN a.name WHEN eb.external_id THEN b.name END))
       FROM jsonb_array_elements(p.players) player),'[]'::jsonb),
    COALESCE((SELECT jsonb_agg(to_jsonb(o) - 'match_id' ORDER BY o.market,o.provider)
      FROM native_7x.cito_live_odds o WHERE o.match_id=m.id AND o.source_at>now()-interval '20 minutes'),'[]'::jsonb)
  FROM native_7x.cito_polymarket_scope s
  JOIN public.matches m ON m.id=s.match_id
  JOIN public.teams a ON a.id=m.team1_id
  JOIN public.teams b ON b.id=m.team2_id
  LEFT JOIN public.tournaments t ON t.id=m.tournament_id
  LEFT JOIN native_7x.cito_room_match_facts f ON f.match_id=m.id
  LEFT JOIN native_7x.cito_live_state l ON l.match_id=m.id AND l.captured_at>now()-interval '20 minutes'
  LEFT JOIN native_7x.cito_live_players p ON p.match_id=m.id AND p.captured_at>now()-interval '20 minutes'
    AND (l.match_id IS NULL OR l.map_name=p.map_name AND l.current_round=p.current_round)
  LEFT JOIN LATERAL (SELECT e.external_id FROM public.external_ids e WHERE e.source_id='cito'
    AND e.entity_type='team' AND e.entity_id=m.team1_id ORDER BY e.fetched_at DESC LIMIT 1) ea ON true
  LEFT JOIN LATERAL (SELECT e.external_id FROM public.external_ids e WHERE e.source_id='cito'
    AND e.entity_type='team' AND e.entity_id=m.team2_id ORDER BY e.fetched_at DESC LIMIT 1) eb ON true
  WHERE m.status IN ('live','upcoming') AND s.verified_at>now()-interval '30 minutes'
    AND m.scheduled_at BETWEEN now()-interval '8 hours' AND now()+interval '36 hours'
  ORDER BY (m.status='live' OR l.match_id IS NOT NULL OR p.match_id IS NOT NULL) DESC,m.scheduled_at,m.id LIMIT 60;
END;
$$;
REVOKE ALL ON FUNCTION public.sevenx_cito_receive_ranking(date,jsonb), public.sevenx_cito_ranking(),
  public.sevenx_cito_match_board() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_cito_receive_ranking(date,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.sevenx_cito_ranking(), public.sevenx_cito_match_board() TO authenticated;

COMMIT;
NOTIFY pgrst,'reload schema';
