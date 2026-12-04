BEGIN;
CREATE OR REPLACE FUNCTION native_7x.publish_change()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  -- Only a dataset name crosses this channel. Clients re-read through the audited authenticated API.
  PERFORM pg_notify('sevenx_native_change', TG_TABLE_NAME);
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION native_7x.publish_change() FROM PUBLIC;

CREATE SCHEMA IF NOT EXISTS sevenx_live_feed;
REVOKE ALL ON SCHEMA sevenx_live_feed FROM PUBLIC, anon, authenticated, service_role;
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='sevenx_events') THEN
    CREATE ROLE sevenx_events LOGIN NOINHERIT CONNECTION LIMIT 3;
  END IF;
END;
$$;
GRANT USAGE ON SCHEMA sevenx_live_feed TO sevenx_events;

CREATE OR REPLACE FUNCTION native_7x.publish_live_fixture()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  -- LISTEN is visible to database users. Keep the notification to an identifier.
  PERFORM pg_notify('sevenx_native_change', 'live:' || NEW.match_id::text);
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION native_7x.publish_live_fixture() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION sevenx_live_feed.matches(fixtures uuid[])
RETURNS TABLE(payload jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF COALESCE(cardinality(fixtures),0) NOT BETWEEN 1 AND 60 THEN RETURN; END IF;
  RETURN QUERY
  SELECT jsonb_build_object('id',m.id,'status','live')
    || CASE WHEN l.match_id IS NULL THEN '{}'::jsonb ELSE jsonb_build_object(
      'map_name',l.map_name,'current_round',l.current_round,'round1',l.round1,'round2',l.round2,
      'bomb_planted',l.bomb_planted,'captured_at',l.captured_at,'map_seen_at',l.map_seen_at,
      'round_clock',l.round_clock,'round_clock_at',l.round_clock_at,'bomb_detail',l.bomb_detail) END
    || CASE WHEN p.match_id IS NULL THEN '{}'::jsonb ELSE jsonb_build_object(
      'players_at',p.captured_at,
      'players', COALESCE((SELECT jsonb_agg(player || jsonb_build_object('team',CASE player->>'team_id'
        WHEN ea.external_id THEN a.name WHEN eb.external_id THEN b.name END))
        FROM jsonb_array_elements(p.players) player),'[]'::jsonb)) END
  FROM native_7x.cito_polymarket_scope s
  JOIN public.matches m ON m.id=s.match_id
  JOIN public.teams a ON a.id=m.team1_id
  JOIN public.teams b ON b.id=m.team2_id
  LEFT JOIN native_7x.cito_live_state l ON l.match_id=m.id AND l.captured_at>now()-interval '20 minutes'
  LEFT JOIN native_7x.cito_live_players p ON p.match_id=m.id AND p.captured_at>now()-interval '20 minutes'
    AND (l.match_id IS NULL OR l.map_name=p.map_name AND l.current_round=p.current_round)
  LEFT JOIN LATERAL (SELECT e.external_id FROM public.external_ids e WHERE e.source_id='cito'
    AND e.entity_type='team' AND e.entity_id=m.team1_id ORDER BY e.fetched_at DESC LIMIT 1) ea ON p.match_id IS NOT NULL
  LEFT JOIN LATERAL (SELECT e.external_id FROM public.external_ids e WHERE e.source_id='cito'
    AND e.entity_type='team' AND e.entity_id=m.team2_id ORDER BY e.fetched_at DESC LIMIT 1) eb ON p.match_id IS NOT NULL
  WHERE s.match_id=ANY(fixtures) AND m.status IN ('live','upcoming')
    AND s.verified_at>now()-interval '30 minutes'
    AND m.scheduled_at BETWEEN now()-interval '8 hours' AND now()+interval '36 hours'
    AND (l.match_id IS NOT NULL OR p.match_id IS NOT NULL);
END;
$$;
REVOKE ALL ON FUNCTION sevenx_live_feed.matches(uuid[]) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION sevenx_live_feed.matches(uuid[]) TO sevenx_events;

DO $$
DECLARE dataset text;
BEGIN
  FOREACH dataset IN ARRAY ARRAY['matches','match_maps','liquipedia_map_results','teams','tournaments','pregame_opinions','predictions',
    'ml_model_versions','ml_runs','shadow_forecasts','fix_snapshots','fix_paper_entries','wallet_addresses',
    'wallet_positions','wallet_trades','shared_cache'] LOOP
    EXECUTE format('CREATE OR REPLACE TRIGGER sevenx_native_event AFTER INSERT OR UPDATE OR DELETE ON public.%I
      FOR EACH STATEMENT EXECUTE FUNCTION native_7x.publish_change()', dataset);
  END LOOP;
  FOREACH dataset IN ARRAY ARRAY['cito_live_state','cito_live_players'] LOOP
    IF to_regclass(format('native_7x.%I',dataset)) IS NOT NULL THEN
      EXECUTE format('CREATE OR REPLACE TRIGGER sevenx_native_live_frame AFTER INSERT OR UPDATE ON native_7x.%I
        FOR EACH ROW EXECUTE FUNCTION native_7x.publish_live_fixture()', dataset);
    END IF;
  END LOOP;
END;
$$;
COMMIT;
