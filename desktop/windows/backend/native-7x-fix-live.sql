BEGIN;

-- The native SSE service and bot already reserve the original three listener connections.
DO $$
BEGIN
  IF EXISTS(SELECT FROM pg_roles WHERE rolname='sevenx_events' AND rolconnlimit=3) THEN
    ALTER ROLE sevenx_events CONNECTION LIMIT 4;
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS native_7x.fix_live_queue (
  match_id uuid PRIMARY KEY REFERENCES public.matches(id),
  revision bigint NOT NULL DEFAULT 1,
  queued_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE IF NOT EXISTS native_7x.fix_cito_score (
  match_id uuid NOT NULL REFERENCES public.matches(id),
  captured_at timestamptz NOT NULL,
  known_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  map_number integer, rounds_a integer NOT NULL, rounds_b integer NOT NULL,
  maps_a integer, maps_b integer, best_of integer,
  PRIMARY KEY(match_id,captured_at)
);
REVOKE ALL ON native_7x.fix_live_queue,native_7x.fix_cito_score FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION native_7x.queue_fix(p_ids uuid[])
RETURNS void LANGUAGE sql SET search_path='' AS $$
  WITH changed AS (
    INSERT INTO native_7x.fix_live_queue AS q(match_id)
    SELECT m.id FROM public.matches m JOIN native_7x.cito_polymarket_scope s ON s.match_id=m.id
    WHERE m.id=ANY(p_ids) AND (m.status='live' OR (m.status='upcoming'
      AND m.scheduled_at BETWEEN now()-interval '15 minutes' AND now()+interval '6 hours'))
    ORDER BY m.id
    ON CONFLICT(match_id) DO UPDATE SET revision=q.revision+1,queued_at=clock_timestamp()
    RETURNING match_id
  )
  SELECT pg_notify('sevenx_fix_pending','') WHERE EXISTS(SELECT FROM changed);
$$;
REVOKE ALL ON FUNCTION native_7x.queue_fix(uuid[]) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION native_7x.fix_fills_ready()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF TG_TABLE_NAME='live_fills' THEN
    PERFORM native_7x.queue_fix(ARRAY(SELECT DISTINCT n.match_id FROM new_fix_fills n WHERE n.match_id IS NOT NULL));
  ELSE
    PERFORM native_7x.queue_fix(ARRAY(
      SELECT DISTINCT link.match_id FROM new_fix_fills n JOIN public.match_market_links link ON link.condition_id=n.condition_id
      WHERE n.timestamp>=now()-interval '5 minutes'
    ));
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION native_7x.fix_fills_ready() FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE TRIGGER sevenx_fix_live_fills AFTER INSERT ON public.live_fills
  REFERENCING NEW TABLE AS new_fix_fills FOR EACH STATEMENT EXECUTE FUNCTION native_7x.fix_fills_ready();
CREATE OR REPLACE TRIGGER sevenx_fix_archive_fills AFTER INSERT ON public.wallet_trades
  REFERENCING NEW TABLE AS new_fix_fills FOR EACH STATEMENT EXECUTE FUNCTION native_7x.fix_fills_ready();

CREATE OR REPLACE FUNCTION native_7x.fix_record_cito_score()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE changed boolean;
BEGIN
  IF NEW.captured_at>clock_timestamp() OR NEW.captured_at<now()-interval '40 seconds' THEN RETURN NEW; END IF;
  changed := TG_OP='INSERT' OR (NEW.map_name,NEW.round1,NEW.round2)
    IS DISTINCT FROM (OLD.map_name,OLD.round1,OLD.round2);
  IF changed OR NOT EXISTS(SELECT FROM native_7x.fix_cito_score h WHERE h.match_id=NEW.match_id
      AND h.captured_at>=NEW.captured_at-interval '15 seconds') THEN
    INSERT INTO native_7x.fix_cito_score(match_id,captured_at,map_number,rounds_a,rounds_b,maps_a,maps_b,best_of)
    SELECT m.id,NEW.captured_at,(c.positions->>native_7x.cito_map_slug(NEW.map_name))::integer,
      NEW.round1,NEW.round2,f.series1,f.series2,CASE WHEN m.format::text IN ('BO1','BO3','BO5') THEN right(m.format::text,1)::integer END
    FROM public.matches m LEFT JOIN native_7x.cito_room_match_facts f ON f.match_id=m.id
    LEFT JOIN native_7x.cito_live_map_catalog c ON c.match_id=m.id WHERE m.id=NEW.match_id
    ON CONFLICT DO NOTHING;
  END IF;
  IF changed THEN PERFORM native_7x.queue_fix(ARRAY[NEW.match_id]); END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION native_7x.fix_record_cito_score() FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE TRIGGER sevenx_fix_cito_score AFTER INSERT OR UPDATE ON native_7x.cito_live_state
  FOR EACH ROW EXECUTE FUNCTION native_7x.fix_record_cito_score();

CREATE OR REPLACE FUNCTION public.sevenx_fix_pending()
RETURNS TABLE(match_id uuid, revision text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT q.match_id,q.revision::text FROM native_7x.fix_live_queue q
  WHERE (SELECT auth.jwt()->>'role')='service_role' ORDER BY q.queued_at,q.match_id LIMIT 12;
$$;
CREATE OR REPLACE FUNCTION public.sevenx_fix_ack(p_id uuid,p_revision text)
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path='' AS $$
  DELETE FROM native_7x.fix_live_queue q WHERE (SELECT auth.jwt()->>'role')='service_role'
    AND q.match_id=p_id AND q.revision::text=p_revision;
$$;
CREATE OR REPLACE FUNCTION public.sevenx_fix_score_history(p_id uuid,p_at timestamptz)
RETURNS SETOF native_7x.fix_cito_score LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT h.* FROM native_7x.fix_cito_score h WHERE (SELECT auth.jwt()->>'role')='service_role'
    AND h.match_id=p_id AND h.captured_at>=p_at-interval '8 hours' AND h.known_at<=p_at
  ORDER BY h.captured_at DESC LIMIT 950;
$$;
CREATE OR REPLACE FUNCTION public.sevenx_fix_baselines()
RETURNS TABLE(tier text,volume numeric) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  WITH recent AS (
    SELECT coalesce(t.tier::text,'?') tier,p.total_usd
    FROM public.matches m LEFT JOIN public.tournaments t ON t.id=m.tournament_id
    JOIN LATERAL (SELECT f.total_usd FROM public.fix_snapshots f WHERE f.match_id=m.id
      AND f.model_version IN ('fix-v9','fix-v10') AND f.total_usd>0
      ORDER BY f.as_of DESC LIMIT 1) p ON true
    WHERE m.status='finished' AND m.scheduled_at>=now()-interval '21 days'
    ORDER BY m.scheduled_at DESC LIMIT 200
  )
  SELECT r.tier,(percentile_cont(.5) WITHIN GROUP(ORDER BY r.total_usd))::numeric
  FROM recent r WHERE (SELECT auth.jwt()->>'role')='service_role' GROUP BY r.tier HAVING count(*)>=3;
$$;
CREATE OR REPLACE FUNCTION native_7x.fix_snapshot_ready()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NEW.model_version='fix-v10' THEN PERFORM pg_notify('sevenx_fix_done',NEW.match_id::text); END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION native_7x.fix_snapshot_ready() FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE TRIGGER sevenx_fix_snapshot_ready AFTER INSERT ON public.fix_snapshots
  FOR EACH ROW EXECUTE FUNCTION native_7x.fix_snapshot_ready();
REVOKE ALL ON FUNCTION public.sevenx_fix_pending(),public.sevenx_fix_ack(uuid,text),public.sevenx_fix_score_history(uuid,timestamptz)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_fix_pending(),public.sevenx_fix_ack(uuid,text),public.sevenx_fix_score_history(uuid,timestamptz)
  TO service_role;
REVOKE ALL ON FUNCTION public.sevenx_fix_baselines() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_fix_baselines() TO service_role;

NOTIFY pgrst,'reload schema';
COMMIT;
