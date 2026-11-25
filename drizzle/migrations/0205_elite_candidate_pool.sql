-- 0205 (owner, 2026-11-25): pool of wallets to compare with the hand-picked elite list ("candidatas a elite").
-- Read-only aggregate over live_fills (buys of a window, per wallet): money, distinct matches, fills. Only the server
-- (service role) may call it. Rollback: DROP FUNCTION public.elite_candidate_pool(timestamptz, numeric, integer, integer).
CREATE OR REPLACE FUNCTION public.elite_candidate_pool(p_since timestamptz, p_min_usd numeric, p_min_matches integer, p_limit integer)
RETURNS TABLE (wallet text, usd numeric, matches integer, fills integer)
LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  SELECT f.wallet, round(sum(f.usd), 2) AS usd, count(DISTINCT f.match_id)::integer AS matches, count(*)::integer AS fills
  FROM public.live_fills f
  WHERE f.side = 'BUY' AND f.block_time >= p_since AND f.match_id IS NOT NULL AND f.price > 0.03 AND f.price < 0.97
  GROUP BY f.wallet
  HAVING sum(f.usd) >= p_min_usd AND count(DISTINCT f.match_id) >= p_min_matches
  ORDER BY sum(f.usd) DESC
  LIMIT least(greatest(p_limit, 1), 500)
$$;
REVOKE ALL ON FUNCTION public.elite_candidate_pool(timestamptz, numeric, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.elite_candidate_pool(timestamptz, numeric, integer, integer) TO service_role;
NOTIFY pgrst, 'reload schema';
