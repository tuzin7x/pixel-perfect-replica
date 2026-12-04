BEGIN;

CREATE OR REPLACE FUNCTION public.sevenx_wallet_conditions()
RETURNS TABLE(condition_id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT l.condition_id
  FROM native_7x.cito_polymarket_scope s
  JOIN public.matches m ON m.id=s.match_id
  JOIN public.match_market_links l ON l.match_id=m.id
  WHERE (SELECT auth.jwt()->>'role')='service_role'
    AND l.condition_id ~ '^0x[0-9a-f]{64}$'
    AND m.scheduled_at BETWEEN now()-interval '12 hours' AND now()+interval '6 hours'
    AND m.status IN ('live','upcoming','finished')
  GROUP BY l.condition_id
  ORDER BY min(CASE m.status WHEN 'live' THEN 0 WHEN 'upcoming' THEN 1 ELSE 2 END),
    min(CASE WHEN s.condition_id=l.condition_id THEN 0 ELSE 1 END),max(m.scheduled_at) DESC,l.condition_id
  LIMIT 200;
$$;
REVOKE ALL ON FUNCTION public.sevenx_wallet_conditions() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_wallet_conditions() TO service_role;

CREATE OR REPLACE FUNCTION native_7x.wallet_market_activity(p_fixture uuid,p_market text DEFAULT NULL)
RETURNS TABLE(event_at timestamptz,address text,alias text,token_id text,condition_id text,market text,
  side text,outcome text,price numeric,value_usd numeric,wallet_id uuid,onchain boolean)
LANGUAGE sql STABLE SET search_path='' AS $$
  WITH ledger AS MATERIALIZED (
    SELECT w.timestamp event_at,a.address,a.alias,w.token_id,w.condition_id,l.market_name AS market,w.side::text,w.outcome,
      w.price,w.size,w.value_usd,w.wallet_id,w.transaction_hash
    FROM public.match_market_links l JOIN public.wallet_trades w ON w.condition_id=l.condition_id
    JOIN public.wallet_addresses a ON a.id=w.wallet_id
    WHERE l.match_id=p_fixture AND (p_market IS NULL OR l.condition_id=p_market)
      AND w.timestamp BETWEEN now()-interval '6 hours' AND now() AND w.received_at<=now()
  ), mirrors AS (
    SELECT t.transaction_hash,t.address,t.condition_id,t.token_id,t.side,
      round(t.price::numeric,6) price,round(t.size::numeric,6) size,count(*) copies
    FROM ledger t WHERE t.transaction_hash IS NOT NULL
    GROUP BY 1,2,3,4,5,6,7
  ), onchain AS (
    SELECT coalesce(f.block_time,f.received_at) event_at,f.wallet,a.alias,f.token_id,f.condition_id,l.market_name,
      f.side::text,f.outcome,f.price,f.usd,a.id, f.tx_hash, f.size,
      row_number() OVER(PARTITION BY f.tx_hash,f.wallet,f.condition_id,f.token_id,f.side,
        round(f.price::numeric,6),round(f.size::numeric,6) ORDER BY f.log_index) copy_number
    FROM public.live_fills f JOIN public.match_market_links l ON l.match_id=f.match_id AND l.condition_id=f.condition_id
    LEFT JOIN public.wallet_addresses a ON a.address=f.wallet
    WHERE f.match_id=p_fixture AND (p_market IS NULL OR f.condition_id=p_market)
      AND f.received_at BETWEEN now()-interval '6 hours' AND now()
      AND coalesce(f.block_time,f.received_at) BETWEEN now()-interval '6 hours' AND now()
  )
  SELECT t.event_at,t.address,t.alias,t.token_id,t.condition_id,t.market,t.side,t.outcome,t.price,t.value_usd,t.wallet_id,false
  FROM ledger t
  UNION ALL
  SELECT f.event_at,f.wallet,f.alias,f.token_id,f.condition_id,f.market_name,f.side,f.outcome,f.price,f.usd,f.id,true
  FROM onchain f
  LEFT JOIN mirrors t ON t.transaction_hash=f.tx_hash AND t.address=f.wallet
      AND t.condition_id=f.condition_id AND t.token_id=f.token_id AND t.side=f.side
      AND t.price=round(f.price::numeric,6) AND t.size=round(f.size::numeric,6)
  WHERE f.copy_number>coalesce(t.copies,0);
$$;
REVOKE ALL ON FUNCTION native_7x.wallet_market_activity(uuid,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION native_7x.notify_wallet_fills()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF EXISTS (SELECT FROM new_fills) THEN PERFORM pg_notify('sevenx_native_change','wallet_trades'); END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION native_7x.notify_wallet_fills() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS sevenx_wallet_fills_event ON public.live_fills;
CREATE TRIGGER sevenx_wallet_fills_event AFTER INSERT ON public.live_fills
  REFERENCING NEW TABLE AS new_fills FOR EACH STATEMENT EXECUTE FUNCTION native_7x.notify_wallet_fills();
DROP TRIGGER IF EXISTS sevenx_wallet_filters_event ON public.wallet_match_events;
CREATE TRIGGER sevenx_wallet_filters_event AFTER INSERT ON public.wallet_match_events
  REFERENCING NEW TABLE AS new_fills FOR EACH STATEMENT EXECUTE FUNCTION native_7x.notify_wallet_fills();
DROP TRIGGER IF EXISTS sevenx_wallet_anomalies_event ON public.trade_anomalies;
CREATE TRIGGER sevenx_wallet_anomalies_event AFTER INSERT ON public.trade_anomalies
  REFERENCING NEW TABLE AS new_fills FOR EACH STATEMENT EXECUTE FUNCTION native_7x.notify_wallet_fills();
NOTIFY pgrst,'reload schema';

COMMIT;
