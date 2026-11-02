-- Introduce ONE active AI bot. Preserve old records and immutable snapshots.
-- New bot mode is a new identity, never reuse a historic mode's stats.
ALTER TABLE public.bot_picks DROP CONSTRAINT IF EXISTS bot_picks_mode_check;
ALTER TABLE public.bot_picks
  ADD CONSTRAINT bot_picks_mode_check
  CHECK(mode IN ('ai','sniper','analyst','underdog'));
ALTER TABLE public.bot_catalog_signals DROP CONSTRAINT IF EXISTS bot_catalog_signals_mode_check;
ALTER TABLE public.bot_catalog_signals
  ADD CONSTRAINT bot_catalog_signals_mode_check
  CHECK(mode IN ('ai','sniper','analyst','underdog'));
-- Existing uniqueness/immutability triggers remain unchanged.
CREATE OR REPLACE FUNCTION public.bot_winrate_metrics(p_since timestamptz DEFAULT NULL)
RETURNS TABLE(
  mode text,total_picks bigint,pending_picks bigint,wins bigint,
  losses bigint,voids bigint,staked_units numeric,net_units numeric,
  average_odds numeric,average_stake numeric,max_drawdown_units numeric
)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
WITH modes(mode) AS (VALUES ('ai'::text),('sniper'::text),('analyst'::text),('underdog'::text)),
eligible AS (
  SELECT * FROM public.bot_picks
  WHERE p_since IS NULL OR created_at>=p_since
),
totals AS (
  SELECT e.mode,
    COUNT(*) AS total_picks,
    COUNT(*) FILTER(WHERE e.outcome='pending') AS pending_picks,
    COUNT(*) FILTER(WHERE e.outcome='won') AS wins,
    COUNT(*) FILTER(WHERE e.outcome='lost') AS losses,
    COUNT(*) FILTER(WHERE e.outcome='void') AS voids,
    COALESCE(SUM(e.stake_units) FILTER(WHERE e.outcome IN ('won','lost')),0) AS staked_units,
    COALESCE(SUM(e.profit_units) FILTER(WHERE e.outcome IN ('won','lost')),0) AS net_units,
    AVG(e.odds_decimal) FILTER(WHERE e.outcome IN ('won','lost') AND e.stake_units>0) AS average_odds,
    AVG(e.stake_units) FILTER(WHERE e.outcome IN ('won','lost') AND e.stake_units>0) AS average_stake
  FROM eligible e GROUP BY e.mode
),
equity AS (
  SELECT e.mode,e.id,e.settled_at,
    COALESCE(SUM(COALESCE(e.profit_units,0)) OVER (
      PARTITION BY e.mode ORDER BY e.settled_at,e.id ROWS UNBOUNDED PRECEDING),0) AS running_profit
  FROM eligible e
  WHERE e.outcome IN ('won','lost','void') AND e.settled_at IS NOT NULL
),
highs AS (
  SELECT mode,
    GREATEST(0,MAX(running_profit) OVER (
      PARTITION BY mode ORDER BY settled_at,id ROWS UNBOUNDED PRECEDING)) AS peak,
    running_profit
  FROM equity
),
drawdowns AS (
  SELECT h.mode,COALESCE(MAX(h.peak-h.running_profit),0) AS max_drawdown_units
  FROM highs h GROUP BY h.mode
)
SELECT m.mode,
  COALESCE(t.total_picks,0),COALESCE(t.pending_picks,0),
  COALESCE(t.wins,0),COALESCE(t.losses,0),COALESCE(t.voids,0),
  COALESCE(t.staked_units,0),COALESCE(t.net_units,0),
  t.average_odds,t.average_stake,COALESCE(d.max_drawdown_units,0)
FROM modes m
LEFT JOIN totals t ON t.mode=m.mode
LEFT JOIN drawdowns d ON d.mode=m.mode
ORDER BY CASE m.mode WHEN 'ai' THEN 0 WHEN 'sniper' THEN 1 WHEN 'analyst' THEN 2 ELSE 3 END;
$$;
GRANT EXECUTE ON FUNCTION public.bot_winrate_metrics(timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bot_winrate_metrics(timestamptz) TO service_role;
