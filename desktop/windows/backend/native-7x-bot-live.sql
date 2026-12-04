BEGIN;

CREATE TABLE IF NOT EXISTS native_7x.bot_live_context (
  match_id uuid PRIMARY KEY REFERENCES public.matches(id),
  processed_at timestamptz NOT NULL,
  context jsonb NOT NULL CHECK (jsonb_typeof(context)='object')
);
ALTER TABLE native_7x.bot_live_context ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON native_7x.bot_live_context FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION native_7x.bot_refresh_live(p_ids uuid[])
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE written integer;
BEGIN
  IF (SELECT auth.jwt()->>'role') IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Canal exclusivo do servidor 7x' USING ERRCODE='42501';
  END IF;
  IF coalesce(cardinality(p_ids),-1) NOT BETWEEN 0 AND 24 THEN RETURN 0; END IF;

  INSERT INTO native_7x.bot_live_context AS previous(match_id,processed_at,context)
  SELECT m.id,clock_timestamp(),jsonb_build_object(
    'team1',m.team1_id,'team2',m.team2_id,'phase',m.status,
    'cito',CASE WHEN s.match_id IS NOT NULL THEN jsonb_build_object(
      'map',s.map_name,'round',s.current_round,'score1',s.round1,'score2',s.round2,
      'bombPlanted',s.bomb_planted,'capturedAt',s.captured_at,
      'players',p.players,'playersAt',p.captured_at) END,
    'polymarket',book.markets
  )
  FROM public.matches m
  JOIN native_7x.cito_polymarket_scope scope ON scope.match_id=m.id
  LEFT JOIN native_7x.cito_live_state s ON s.match_id=m.id AND s.captured_at>=now()-interval '5 minutes'
  LEFT JOIN native_7x.cito_live_players p ON p.match_id=m.id AND p.map_name=s.map_name AND p.current_round=s.current_round
    AND p.captured_at>=now()-interval '5 minutes'
  LEFT JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object('market',o.market,'condition',o.condition_id,'odds1',o.team1_odds,
      'odds2',o.team2_odds,'state',o.market_status,'capturedAt',o.source_at) ORDER BY o.market) markets
    FROM native_7x.cito_live_odds o WHERE o.match_id=m.id AND o.provider='polymarket'
  ) book ON true
  WHERE m.source_id='cito' AND m.status IN ('live','upcoming')
    AND scope.verified_at>=now()-interval '30 minutes'
    AND (m.status='live' OR m.scheduled_at BETWEEN now() AND now()+interval '3 hours')
    AND (m.id=ANY(p_ids) OR (cardinality(p_ids)=0 AND m.status='live'))
    AND (s.match_id IS NOT NULL OR book.markets IS NOT NULL)
  ORDER BY m.scheduled_at LIMIT 24
  ON CONFLICT (match_id) DO UPDATE SET processed_at=EXCLUDED.processed_at,context=EXCLUDED.context
  WHERE previous.context IS DISTINCT FROM EXCLUDED.context;
  GET DIAGNOSTICS written = ROW_COUNT;
  RETURN written;
END;
$$;
REVOKE EXECUTE ON FUNCTION native_7x.bot_refresh_live(uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION native_7x.bot_refresh_live(uuid[]) TO service_role;

CREATE OR REPLACE FUNCTION public.sevenx_bot_refresh_live(p_ids uuid[])
RETURNS integer LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  SELECT native_7x.bot_refresh_live(p_ids);
$$;
REVOKE EXECUTE ON FUNCTION public.sevenx_bot_refresh_live(uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_bot_refresh_live(uuid[]) TO service_role;

CREATE TABLE IF NOT EXISTS native_7x.bot_quote_history (
  condition_id text NOT NULL, sample_bucket bigint NOT NULL, observed_at timestamptz NOT NULL,
  odd1 numeric, odd2 numeric, PRIMARY KEY(condition_id,sample_bucket)
);
ALTER TABLE native_7x.bot_quote_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON native_7x.bot_quote_history FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION native_7x.bot_notify_polymarket()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NEW.market_status='open' AND NEW.condition_id ~ '^0x[0-9a-f]{64}$' THEN
    INSERT INTO native_7x.bot_quote_history(condition_id,sample_bucket,observed_at,odd1,odd2)
    VALUES(NEW.condition_id,floor(extract(epoch FROM NEW.source_at)/10)::bigint,NEW.source_at,NEW.team1_odds,NEW.team2_odds)
    ON CONFLICT DO NOTHING;
  END IF;
  PERFORM pg_notify('sevenx_bot_quote', NEW.match_id::text);
  RETURN NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION native_7x.bot_notify_polymarket() FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE TRIGGER sevenx_bot_quote_change AFTER INSERT OR UPDATE ON native_7x.cito_live_odds
  FOR EACH ROW WHEN (NEW.provider='polymarket') EXECUTE FUNCTION native_7x.bot_notify_polymarket();

CREATE OR REPLACE FUNCTION native_7x.bot_chart_quotes(p_condition text,p_slot integer,p_from timestamptz,p_through timestamptz)
RETURNS TABLE(t bigint,price numeric) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  WITH sampled AS (
    SELECT DISTINCT ON (floor(extract(epoch FROM q.observed_at) / greatest(10,extract(epoch FROM p_through-p_from)/220)))
      q.observed_at,CASE p_slot WHEN 1 THEN q.odd1 ELSE q.odd2 END odd
    FROM native_7x.bot_quote_history q
    WHERE (SELECT auth.jwt()->>'role')='service_role' AND p_slot IN (1,2) AND q.condition_id=p_condition
      AND q.observed_at BETWEEN greatest(p_from,p_through-interval '72 hours') AND least(p_through,now())
    ORDER BY floor(extract(epoch FROM q.observed_at) / greatest(10,extract(epoch FROM p_through-p_from)/220)),q.observed_at
  )
  SELECT (extract(epoch FROM observed_at)*1000)::bigint,1.0/odd FROM sampled WHERE odd>1 ORDER BY observed_at LIMIT 240;
$$;
REVOKE ALL ON FUNCTION native_7x.bot_chart_quotes(text,integer,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION native_7x.bot_chart_quotes(text,integer,timestamptz,timestamptz) TO service_role;
CREATE OR REPLACE FUNCTION public.sevenx_bot_chart_quotes(p_condition text,p_slot integer,p_from timestamptz,p_through timestamptz)
RETURNS TABLE(t bigint,price numeric) LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT * FROM native_7x.bot_chart_quotes(p_condition,p_slot,p_from,p_through);
$$;
REVOKE ALL ON FUNCTION public.sevenx_bot_chart_quotes(text,integer,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_bot_chart_quotes(text,integer,timestamptz,timestamptz) TO service_role;

NOTIFY pgrst,'reload schema';
COMMIT;
