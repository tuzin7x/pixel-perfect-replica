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
ALTER TABLE native_7x.cito_live_state ADD COLUMN IF NOT EXISTS map_seen_at timestamptz;
ALTER TABLE native_7x.cito_live_state ADD COLUMN IF NOT EXISTS round_clock integer CHECK(round_clock BETWEEN 0 AND 300);
ALTER TABLE native_7x.cito_live_state ADD COLUMN IF NOT EXISTS round_clock_at timestamptz;
ALTER TABLE native_7x.cito_live_state ADD COLUMN IF NOT EXISTS bomb_detail jsonb;
ALTER TABLE native_7x.cito_live_state ADD COLUMN IF NOT EXISTS retired_maps text[] NOT NULL DEFAULT '{}';
CREATE TABLE IF NOT EXISTS native_7x.cito_live_map_catalog (
  match_id uuid PRIMARY KEY REFERENCES native_7x.cito_polymarket_scope(match_id) ON DELETE CASCADE,
  positions jsonb NOT NULL,
  started_position integer NOT NULL CHECK (started_position BETWEEN 1 AND 5)
);
ALTER TABLE native_7x.cito_live_map_catalog ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE native_7x.cito_live_map_catalog FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION native_7x.cito_map_slug(raw text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SET search_path='' AS $$
  SELECT regexp_replace(regexp_replace(lower(btrim(raw)), '^de_', ''), '[^a-z0-9]', '', 'g');
$$;

CREATE OR REPLACE FUNCTION public.sevenx_cito_record_map_catalog(cito_match text, entries jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE scoped uuid; sequence jsonb; started integer; valid_count integer; unique_names integer; unique_slots integer;
BEGIN
  IF auth.jwt()->>'role' IS DISTINCT FROM 'service_role' THEN RETURN false; END IF;
  IF jsonb_typeof(entries) IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  IF jsonb_array_length(entries) NOT BETWEEN 1 AND 5 THEN RETURN false; END IF;
  SELECT s.match_id INTO scoped FROM native_7x.cito_polymarket_scope s
    JOIN public.matches m ON m.id=s.match_id
    WHERE s.cito_id=cito_match AND s.verified_at>now()-interval '30 minutes' AND m.status IN ('live','upcoming');
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT jsonb_object_agg(slug,position), max(position) FILTER (WHERE status IN ('live','completed')),
    count(*), count(DISTINCT slug), count(DISTINCT position)
    INTO sequence, started, valid_count, unique_names, unique_slots
  FROM (
    SELECT native_7x.cito_map_slug(map) AS slug, position, status
    FROM jsonb_to_recordset(entries) item(map text,position integer,status text)
    WHERE position BETWEEN 1 AND 5 AND status IN ('live','completed','upcoming')
  ) catalog WHERE slug ~ '^[a-z0-9]{2,40}$' AND slug NOT IN ('tbd','unknown','default');
  IF started IS NULL OR valid_count<>unique_names OR valid_count<>unique_slots THEN RETURN false; END IF;
  INSERT INTO native_7x.cito_live_map_catalog AS previous(match_id,positions,started_position)
  VALUES(scoped,sequence,started)
  ON CONFLICT(match_id) DO UPDATE SET positions=previous.positions || EXCLUDED.positions,
    started_position=EXCLUDED.started_position
  WHERE EXCLUDED.started_position>=previous.started_position;
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.sevenx_cito_record_map_catalog(text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_cito_record_map_catalog(text,jsonb) TO service_role;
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

CREATE OR REPLACE FUNCTION native_7x.guard_cito_map_progress()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
  next_map text := native_7x.cito_map_slug(NEW.map_name);
  old_map text;
  announced_position integer;
  active_position integer;
  active_state native_7x.cito_live_state%ROWTYPE;
BEGIN
  IF next_map IS NULL OR next_map !~ '^[a-z0-9]{2,40}$' OR next_map IN ('tbd','unknown','default') THEN RETURN NULL; END IF;
  SELECT (c.positions->>next_map)::integer,c.started_position INTO announced_position,active_position
    FROM native_7x.cito_live_map_catalog c WHERE c.match_id=NEW.match_id;
  IF announced_position IS NOT NULL AND announced_position<>active_position THEN RETURN NULL; END IF;
  NEW.map_name := 'de_' || next_map;
  IF TG_OP='UPDATE' THEN
    old_map := native_7x.cito_map_slug(OLD.map_name);
    IF old_map=next_map AND NEW.current_round<OLD.current_round THEN RETURN NULL; END IF;
  END IF;
  IF TG_TABLE_NAME='cito_live_state' AND TG_OP='UPDATE' THEN
    IF old_map=next_map AND NEW.round1+NEW.round2<OLD.round1+OLD.round2 THEN RETURN NULL; END IF;
    IF announced_position IS NULL AND next_map=ANY(OLD.retired_maps) THEN RETURN NULL; END IF;
    IF old_map IS DISTINCT FROM next_map AND old_map IS NOT NULL THEN
      NEW.retired_maps := array_append(array_remove(OLD.retired_maps,old_map),old_map);
    END IF;
  ELSIF TG_TABLE_NAME='cito_live_players' THEN
    SELECT s.* INTO active_state FROM native_7x.cito_live_state s WHERE s.match_id=NEW.match_id;
    IF FOUND AND ((announced_position IS NULL AND next_map=ANY(active_state.retired_maps)) OR
      (next_map=native_7x.cito_map_slug(active_state.map_name) AND NEW.current_round<active_state.current_round))
    THEN RETURN NULL; END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION native_7x.guard_cito_map_progress(),native_7x.cito_map_slug(text) FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER cito_guard_map BEFORE INSERT OR UPDATE ON native_7x.cito_live_state
  FOR EACH ROW EXECUTE FUNCTION native_7x.guard_cito_map_progress();
CREATE OR REPLACE TRIGGER cito_guard_map BEFORE INSERT OR UPDATE ON native_7x.cito_live_players
  FOR EACH ROW EXECUTE FUNCTION native_7x.guard_cito_map_progress();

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
ALTER TABLE native_7x.cito_live_odds ADD COLUMN IF NOT EXISTS condition_id text;
ALTER TABLE native_7x.cito_live_odds ADD COLUMN IF NOT EXISTS direction1 integer NOT NULL DEFAULT 0;
ALTER TABLE native_7x.cito_live_odds ADD COLUMN IF NOT EXISTS direction2 integer NOT NULL DEFAULT 0;
CREATE OR REPLACE TRIGGER sevenx_native_event AFTER INSERT OR UPDATE ON native_7x.cito_live_odds
  FOR EACH STATEMENT EXECUTE FUNCTION native_7x.publish_change();


CREATE TABLE IF NOT EXISTS native_7x.cito_game_events (
  match_id uuid NOT NULL REFERENCES native_7x.cito_polymarket_scope(match_id),
  event_key text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('kill','plant','defuse','round')),
  occurred_at timestamptz NOT NULL,
  map_name text,
  round_number integer CHECK(round_number BETWEEN 0 AND 200),
  actor text,
  subject text,
  extra text,
  official boolean NOT NULL DEFAULT false,
  PRIMARY KEY(match_id,event_key)
);
ALTER TABLE native_7x.cito_game_events ADD COLUMN IF NOT EXISTS flags jsonb NOT NULL DEFAULT '{}'::jsonb;
CREATE INDEX IF NOT EXISTS cito_game_event_time ON native_7x.cito_game_events (match_id,occurred_at DESC);
ALTER TABLE native_7x.cito_game_events ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE TRIGGER sevenx_native_event AFTER INSERT OR UPDATE ON native_7x.cito_game_events
  FOR EACH ROW EXECUTE FUNCTION native_7x.publish_change();

CREATE OR REPLACE FUNCTION native_7x.record_cito_state_events()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE winner text;
BEGIN
  IF NEW.bomb_planted IS TRUE AND
    (TG_OP='INSERT' OR OLD.bomb_planted IS DISTINCT FROM true OR
      OLD.map_name IS DISTINCT FROM NEW.map_name OR OLD.current_round IS DISTINCT FROM NEW.current_round) THEN
    INSERT INTO native_7x.cito_game_events(match_id,event_key,kind,occurred_at,map_name,round_number)
    VALUES(NEW.match_id,'state:plant:'||NEW.map_name||':'||NEW.current_round,'plant',NEW.captured_at,NEW.map_name,NEW.current_round)
    ON CONFLICT DO NOTHING;
  END IF;
  IF TG_OP='UPDATE' AND OLD.map_name=NEW.map_name AND
    ((NEW.round1=OLD.round1+1 AND NEW.round2=OLD.round2) OR (NEW.round2=OLD.round2+1 AND NEW.round1=OLD.round1)) THEN
    SELECT t.name INTO winner FROM public.matches m JOIN public.teams t
      ON t.id=CASE WHEN NEW.round1>OLD.round1 THEN m.team1_id ELSE m.team2_id END WHERE m.id=NEW.match_id;
    INSERT INTO native_7x.cito_game_events(match_id,event_key,kind,occurred_at,map_name,round_number,actor,extra)
    VALUES(NEW.match_id,'state:round:'||NEW.map_name||':'||(NEW.round1+NEW.round2),'round',NEW.captured_at,
      NEW.map_name,NEW.round1+NEW.round2,winner,NEW.round1||'–'||NEW.round2)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION native_7x.record_cito_player_events()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF OLD.map_name IS DISTINCT FROM NEW.map_name OR OLD.current_round IS DISTINCT FROM NEW.current_round
    OR NEW.captured_at-OLD.captured_at > interval '45 seconds' THEN RETURN NULL; END IF;
  IF NEW.current_round <= 1 AND (jsonb_array_length(NEW.players)<10 OR jsonb_array_length(OLD.players)<10
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.players || OLD.players) row
      WHERE COALESCE((row->>'rounds_played')::integer,0)>1 OR COALESCE((row->>'deaths')::integer,0)>1
        OR COALESCE((row->>'kills')::integer,0)>5)) THEN RETURN NULL; END IF;
  INSERT INTO native_7x.cito_game_events(match_id,event_key,kind,occurred_at,map_name,round_number,subject)
  SELECT NEW.match_id,'state:kill:'||NEW.map_name||':'||NEW.current_round||':'||
    COALESCE(p->>'id',(p->>'team_id')||':'||(p->>'nickname')),
    'kill',NEW.captured_at,NEW.map_name,NEW.current_round,p->>'nickname'
  FROM jsonb_array_elements(NEW.players) p
  JOIN jsonb_array_elements(OLD.players) before
    ON COALESCE(p->>'id',(p->>'team_id')||':'||(p->>'nickname'))=
       COALESCE(before->>'id',(before->>'team_id')||':'||(before->>'nickname'))
  WHERE p->>'nickname' IS NOT NULL AND
    ((before->>'alive'='true' AND p->>'alive'='false') OR
     (p->>'deaths' ~ '^[0-9]{1,3}$' AND before->>'deaths' ~ '^[0-9]{1,3}$' AND
         (p->>'deaths')::integer > (before->>'deaths')::integer))
  ON CONFLICT DO NOTHING;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE TRIGGER cito_log_state AFTER INSERT OR UPDATE ON native_7x.cito_live_state
  FOR EACH ROW EXECUTE FUNCTION native_7x.record_cito_state_events();
CREATE OR REPLACE TRIGGER cito_log_players AFTER UPDATE ON native_7x.cito_live_players
  FOR EACH ROW EXECUTE FUNCTION native_7x.record_cito_player_events();

CREATE OR REPLACE FUNCTION public.sevenx_cito_receive_game_events(cito_match text, entries jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  INSERT INTO native_7x.cito_game_events(match_id,event_key,kind,occurred_at,map_name,round_number,actor,subject,extra,official,flags)
  SELECT s.match_id,'cito:'||e.event_key,e.kind,e.occurred_at,left(e.map_name,60),e.round_number,
    left(e.actor,90),left(e.subject,90),left(e.extra,90),true,
    CASE WHEN jsonb_typeof(e.flags)='object' THEN e.flags ELSE '{}'::jsonb END
  FROM native_7x.cito_polymarket_scope s
  CROSS JOIN LATERAL jsonb_to_recordset(entries) e(event_key text,kind text,occurred_at timestamptz,
    map_name text,round_number integer,actor text,subject text,extra text,flags jsonb)
  WHERE auth.jwt()->>'role'='service_role' AND s.verified_at>now()-interval '30 minutes'
    AND s.cito_id=cito_match AND jsonb_typeof(entries)='array' AND jsonb_array_length(entries)<=500
    AND e.event_key ~ '^[a-zA-Z0-9_:-]{1,110}$' AND e.kind IN ('kill','plant','defuse','round')
    AND e.occurred_at BETWEEN now()-interval '8 hours' AND now()+interval '1 minute'
  ON CONFLICT(match_id,event_key) DO UPDATE SET actor=COALESCE(EXCLUDED.actor,cito_game_events.actor),
    subject=COALESCE(EXCLUDED.subject,cito_game_events.subject),extra=COALESCE(EXCLUDED.extra,cito_game_events.extra),
    flags=cito_game_events.flags||EXCLUDED.flags
  WHERE (EXCLUDED.actor IS NOT NULL AND EXCLUDED.actor IS DISTINCT FROM cito_game_events.actor)
     OR (EXCLUDED.extra IS NOT NULL AND EXCLUDED.extra IS DISTINCT FROM cito_game_events.extra)
     OR NOT (cito_game_events.flags @> EXCLUDED.flags);
$$;

CREATE OR REPLACE FUNCTION public.sevenx_cito_enrich_demo_kills(cito_match text, stage_map text, entries jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE updated integer;
BEGIN
  IF auth.jwt()->>'role' IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Feed exclusivo do servidor 7x' USING ERRCODE='42501';
  END IF;
  IF jsonb_typeof(entries) IS DISTINCT FROM 'array' OR jsonb_array_length(entries)>500 THEN RETURN 0; END IF;
  WITH parsed AS (
    SELECT e.*,count(*) OVER(PARTITION BY e.round_number,lower(e.subject)) AS occurrences
    FROM jsonb_to_recordset(entries) e(round_number integer,actor text,subject text,extra text,flags jsonb)
    WHERE e.round_number>0 AND e.actor IS NOT NULL AND e.subject IS NOT NULL
  )
  UPDATE native_7x.cito_game_events observed
  SET actor=left(parsed.actor,90),extra=COALESCE(left(parsed.extra,90),observed.extra),
      flags=observed.flags||COALESCE(parsed.flags,'{}'::jsonb)||'{"demo":true}'::jsonb
  FROM native_7x.cito_polymarket_scope scoped,parsed
  WHERE scoped.cito_id=cito_match AND scoped.match_id=observed.match_id AND observed.kind='kill'
    AND NOT observed.official AND NOT (observed.flags ? 'demo') AND parsed.occurrences=1
    AND observed.round_number=parsed.round_number AND lower(observed.subject)=lower(parsed.subject)
    AND regexp_replace(lower(observed.map_name),'^de_','')=regexp_replace(lower(stage_map),'^de_','');
  GET DIAGNOSTICS updated=ROW_COUNT;
  RETURN updated;
END;
$$;

CREATE OR REPLACE FUNCTION native_7x.cito_game_log(fixture uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT COALESCE(jsonb_agg(to_jsonb(log) ORDER BY log.occurred_at DESC,log.event_key),'[]'::jsonb)
  FROM (
    SELECT e.event_key,e.kind,e.occurred_at,e.map_name,e.round_number,e.actor,e.subject,e.extra,e.official,e.flags
    FROM native_7x.cito_game_events e WHERE e.match_id=fixture AND e.occurred_at>now()-interval '8 hours'
      AND NOT (NOT e.official AND EXISTS(
        SELECT 1 FROM native_7x.cito_game_events o
        WHERE o.match_id=e.match_id AND o.official AND o.kind=e.kind
          AND o.occurred_at BETWEEN e.occurred_at-interval '18 seconds' AND e.occurred_at+interval '18 seconds'
          AND (e.kind IN ('plant','round') OR lower(o.subject)=lower(e.subject))
          AND (o.round_number IS NULL OR e.round_number IS NULL OR o.round_number=e.round_number)))
    ORDER BY e.occurred_at DESC,e.event_key LIMIT 30
  ) log;
$$;

REVOKE ALL ON FUNCTION public.sevenx_cito_receive_game_events(text,jsonb), native_7x.cito_game_log(uuid),
  public.sevenx_cito_enrich_demo_kills(text,text,jsonb),
  native_7x.record_cito_state_events(), native_7x.record_cito_player_events() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_cito_receive_game_events(text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.sevenx_cito_enrich_demo_kills(text,text,jsonb) TO service_role;

DROP FUNCTION IF EXISTS public.sevenx_cito_live_rooms();
CREATE FUNCTION public.sevenx_cito_live_rooms()
RETURNS TABLE (cito_id text, status text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT s.cito_id,m.status::text FROM native_7x.cito_polymarket_scope s JOIN public.matches m ON m.id=s.match_id
  WHERE auth.jwt() ->> 'role' = 'service_role' AND m.status IN ('live','upcoming')
    AND s.verified_at > now()-interval '30 minutes'
    AND m.scheduled_at BETWEEN now()-interval '8 hours' AND now()+interval '36 hours'
  ORDER BY (m.status='live') DESC,m.scheduled_at,s.cito_id LIMIT 32;
$$;

DROP FUNCTION IF EXISTS public.sevenx_cito_receive_live(text,timestamptz,text,integer,integer,integer,boolean);
DROP FUNCTION IF EXISTS public.sevenx_cito_receive_live(text,timestamptz,text,integer,integer,integer,boolean,integer);
CREATE OR REPLACE FUNCTION public.sevenx_cito_receive_live(cito_match text, captured timestamptz,
  map_name text, current_round integer, score1 integer, score2 integer, bomb boolean, round_time integer DEFAULT NULL,
  bomb_status jsonb DEFAULT NULL)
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
  INSERT INTO native_7x.cito_live_state AS state(match_id,map_name,current_round,round1,round2,bomb_planted,captured_at,map_seen_at,round_clock,round_clock_at,bomb_detail)
  VALUES (scope.match_id,left(map_name,40),current_round,
     CASE WHEN scope.provider_swapped THEN score2 ELSE score1 END,
     CASE WHEN scope.provider_swapped THEN score1 ELSE score2 END,bomb,captured,captured,
     CASE WHEN bomb IS NOT TRUE AND round_time>0 THEN round_time END,
     CASE WHEN bomb IS NOT TRUE AND round_time>0 THEN captured END,
     CASE WHEN bomb IS TRUE AND jsonb_typeof(bomb_status)='object' THEN bomb_status END)
  ON CONFLICT ON CONSTRAINT cito_live_state_pkey DO UPDATE SET map_name=EXCLUDED.map_name,current_round=EXCLUDED.current_round,
     round1=EXCLUDED.round1,round2=EXCLUDED.round2,bomb_planted=EXCLUDED.bomb_planted,captured_at=EXCLUDED.captured_at,
     map_seen_at=CASE WHEN state.map_name=EXCLUDED.map_name THEN COALESCE(state.map_seen_at,state.captured_at) ELSE EXCLUDED.captured_at END,
     round_clock=COALESCE(EXCLUDED.round_clock,CASE WHEN EXCLUDED.bomb_planted IS NOT TRUE
        AND (state.map_name,state.current_round,state.round1,state.round2)=
            (EXCLUDED.map_name,EXCLUDED.current_round,EXCLUDED.round1,EXCLUDED.round2)
        AND state.round_clock_at IS NOT NULL THEN state.round_clock END),
     round_clock_at=COALESCE(EXCLUDED.round_clock_at,CASE WHEN EXCLUDED.bomb_planted IS NOT TRUE
        AND (state.map_name,state.current_round,state.round1,state.round2)=
            (EXCLUDED.map_name,EXCLUDED.current_round,EXCLUDED.round1,EXCLUDED.round2)
        THEN state.round_clock_at END),
     bomb_detail=EXCLUDED.bomb_detail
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
REVOKE ALL ON FUNCTION public.sevenx_cito_live_rooms(), public.sevenx_cito_receive_live(text,timestamptz,text,integer,integer,integer,boolean,integer,jsonb),
  public.sevenx_cito_live_board(), public.sevenx_cito_receive_players(text,timestamptz,text,integer,jsonb),
  public.sevenx_cito_players_board(), public.sevenx_cito_receive_odds(text,timestamptz,text,text,numeric,numeric,text),
  public.sevenx_cito_odds_board() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_cito_live_rooms(), public.sevenx_cito_receive_live(text,timestamptz,text,integer,integer,integer,boolean,integer,jsonb),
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

CREATE OR REPLACE FUNCTION public.sevenx_cito_poly_books()
RETURNS TABLE (cito_id text, books jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT s.cito_id,s.poly_books
  FROM native_7x.cito_polymarket_scope s JOIN public.matches m ON m.id=s.match_id
  WHERE auth.jwt()->>'role'='service_role' AND s.verified_at>now()-interval '10 minutes'
    AND m.status IN ('live','upcoming') AND m.scheduled_at BETWEEN now()-interval '8 hours' AND now()+interval '36 hours'
    AND jsonb_array_length(s.poly_books)>0
  ORDER BY (m.status='live') DESC,m.scheduled_at LIMIT 32;
$$;
CREATE OR REPLACE FUNCTION public.sevenx_cito_receive_poly_quote(cito_match text, captured timestamptz,
  market_key text, condition_key text, price1 numeric, price2 numeric, quote_status text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE scope native_7x.cito_polymarket_scope%ROWTYPE;
BEGIN
  IF auth.jwt()->>'role' IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Feed exclusivo do servidor 7x' USING ERRCODE='42501'; END IF;
  IF captured NOT BETWEEN now()-interval '1 minute' AND now()+interval '1 minute' OR
    market_key !~ '^(h2h|map_h2h_[1-5])$' OR condition_key !~ '^0x[0-9a-f]{64}$' OR
    quote_status NOT IN ('open','suspended','closed') THEN RETURN false; END IF;
  SELECT s.* INTO scope FROM native_7x.cito_polymarket_scope s JOIN public.matches m ON m.id=s.match_id
  WHERE s.cito_id=cito_match AND m.status IN ('live','upcoming') AND s.verified_at>now()-interval '10 minutes'
    AND EXISTS(SELECT 1 FROM jsonb_array_elements(s.poly_books) b WHERE b->>'market'=market_key AND b->>'condition'=condition_key);
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO native_7x.cito_live_odds AS prev(match_id,market,provider,team1_odds,team2_odds,market_status,source_at,condition_id)
  VALUES(scope.match_id,market_key,'polymarket',CASE WHEN scope.provider_swapped THEN price2 ELSE price1 END,
    CASE WHEN scope.provider_swapped THEN price1 ELSE price2 END,quote_status,captured,condition_key)
  ON CONFLICT ON CONSTRAINT cito_live_odds_pkey DO UPDATE SET
    direction1=CASE WHEN prev.condition_id IS DISTINCT FROM EXCLUDED.condition_id OR prev.market_status<>'open'
       OR EXCLUDED.market_status<>'open' OR prev.team1_odds IS NULL OR EXCLUDED.team1_odds IS NULL THEN 0
       WHEN prev.team1_odds=EXCLUDED.team1_odds THEN prev.direction1 ELSE sign(EXCLUDED.team1_odds-prev.team1_odds)::integer END,
    direction2=CASE WHEN prev.condition_id IS DISTINCT FROM EXCLUDED.condition_id OR prev.market_status<>'open'
       OR EXCLUDED.market_status<>'open' OR prev.team2_odds IS NULL OR EXCLUDED.team2_odds IS NULL THEN 0
       WHEN prev.team2_odds=EXCLUDED.team2_odds THEN prev.direction2 ELSE sign(EXCLUDED.team2_odds-prev.team2_odds)::integer END,
    team1_odds=EXCLUDED.team1_odds,team2_odds=EXCLUDED.team2_odds,market_status=EXCLUDED.market_status,
    source_at=EXCLUDED.source_at,condition_id=EXCLUDED.condition_id
  WHERE EXCLUDED.source_at>prev.source_at AND
    (EXCLUDED.team1_odds,EXCLUDED.team2_odds,EXCLUDED.market_status,EXCLUDED.condition_id) IS DISTINCT FROM
    (prev.team1_odds,prev.team2_odds,prev.market_status,prev.condition_id);
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.sevenx_cito_poly_books(), public.sevenx_cito_receive_poly_quote(text,timestamptz,text,text,numeric,numeric,text)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_cito_poly_books(), public.sevenx_cito_receive_poly_quote(text,timestamptz,text,text,numeric,numeric,text) TO service_role;

DROP FUNCTION IF EXISTS public.sevenx_cito_match_board();
CREATE FUNCTION public.sevenx_cito_match_board()
RETURNS TABLE (id uuid, team1 text, team2 text, tournament text, status text, scheduled_at timestamptz,
  series1 integer, series2 integer, map_name text, current_round integer, round1 integer, round2 integer,
  bomb_planted boolean, captured_at timestamptz, players_at timestamptz, players jsonb, odds jsonb, game_log jsonb,
  logo1 text,logo2 text,map_seen_at timestamptz,round_clock integer,bomb_detail jsonb,round_clock_at timestamptz)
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
      FROM native_7x.cito_live_odds o WHERE o.match_id=m.id AND o.provider='polymarket' AND s.verified_at>now()-interval '10 minutes'
        AND EXISTS(SELECT 1 FROM jsonb_array_elements(s.poly_books) b WHERE b->>'market'=o.market AND b->>'condition'=o.condition_id)),'[]'::jsonb),
    native_7x.cito_game_log(m.id),art_a.file_name,art_b.file_name,l.map_seen_at,l.round_clock,l.bomb_detail,l.round_clock_at
  FROM native_7x.cito_polymarket_scope s
  JOIN public.matches m ON m.id=s.match_id
  JOIN public.teams a ON a.id=m.team1_id
  JOIN public.teams b ON b.id=m.team2_id
  LEFT JOIN native_7x.cito_team_art art_a ON art_a.team_id=m.team1_id
  LEFT JOIN native_7x.cito_team_art art_b ON art_b.team_id=m.team2_id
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
