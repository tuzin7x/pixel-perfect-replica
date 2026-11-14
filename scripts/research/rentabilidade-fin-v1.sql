-- Rentabilidade (missão 2026-11-14): uma linha por palpite oficial decidido com odd e probabilidade numérica (P5 de
-- placar-populacoes.sql, mais as inclinações p11), com o preço DO MOMENTO DO REGISTRO e o fechamento R47.
-- SOMENTE LEITURA. A regra fin-v1 é aplicada fora do banco, com o mesmo código da produção
-- (scripts/research/rentabilidade-fin-v1.ts lê o JSON desta consulta). Nada aqui escolhe lado.
--
-- Lado escolhido: inputs.referenceQuote (bestAsk, bestBid, askSize gravados no registro); sem ele, ask = 1/odd.
-- Outro lado: tick negociável mais próximo do registro (até 10 min antes ou depois); sem ele, sem preço justo.
-- Fechamento: último tick negociável até 30 min antes do início real (spread <= 0,10 nos dois lados, sem margem),
-- reserva = snapshot T-30, como engine/market-close.ts.
WITH base AS (
  SELECT o.id, o.match_id, o.team1_id, o.team2_id, o.picked_team_id, o.basis, o.outcome, o.recorded_at, o.scheduled_at,
    m.scheduled_at AS real_start, o.reference_odds::float AS odds, o.inputs->>'policyVersion' AS policy,
    CASE WHEN o.picked_team_id = o.team1_id THEN (o.inputs->>'probability1')::float ELSE 1 - (o.inputs->>'probability1')::float END AS p,
    (o.inputs->'referenceQuote'->>'bestAsk')::float AS rq_ask, (o.inputs->'referenceQuote'->>'bestBid')::float AS rq_bid,
    (o.inputs->'referenceQuote'->>'askSize')::float AS rq_size
  FROM pregame_opinions o JOIN matches m ON m.id = o.match_id
  WHERE o.kind = 'recorded_model' AND o.basis IN ('model','moderate','consensus','ml','ensemble','lean') AND o.reference_odds > 1
    AND o.outcome IN ('won','lost') AND jsonb_typeof(o.inputs->'probability1') = 'number' AND o.recorded_at < o.scheduled_at
), rec AS (
  SELECT DISTINCT ON (b.id) b.id,
    CASE WHEN k.team1_id = b.picked_team_id THEN k.team2_ask ELSE k.team1_ask END::float AS o_ask,
    CASE WHEN k.team1_id = b.picked_team_id THEN k.team2_bid ELSE k.team1_bid END::float AS o_bid,
    CASE WHEN k.team1_id = b.picked_team_id THEN k.team1_ask ELSE k.team2_ask END::float AS t_ask,
    CASE WHEN k.team1_id = b.picked_team_id THEN k.team1_bid ELSE k.team2_bid END::float AS t_bid
  FROM base b JOIN polymarket_odds_ticks k ON k.match_id = b.match_id
  WHERE k.tradeable AND k.observed_at BETWEEN b.recorded_at - interval '10 minutes' AND b.recorded_at + interval '10 minutes'
    AND k.observed_at < b.real_start
  ORDER BY b.id, abs(extract(epoch FROM k.observed_at - b.recorded_at)), k.id
), tick AS (
  SELECT DISTINCT ON (b.id) b.id, k.team1_id AS k1, ((k.team1_bid + k.team1_ask) / 2) / (((k.team1_bid + k.team1_ask) / 2) + ((k.team2_bid + k.team2_ask) / 2)) AS f1
  FROM base b JOIN polymarket_odds_ticks k ON k.match_id = b.match_id
  WHERE k.tradeable AND k.observed_at < b.real_start AND k.observed_at >= b.real_start - interval '30 minutes'
    AND k.team1_bid > 0 AND k.team1_ask < 1 AND k.team2_bid > 0 AND k.team2_ask < 1 AND k.team1_bid <= k.team1_ask AND k.team2_bid <= k.team2_ask
    AND k.team1_ask - k.team1_bid <= 0.1 AND k.team2_ask - k.team2_bid <= 0.1
  ORDER BY b.id, k.observed_at DESC, k.id DESC
), snap AS (
  SELECT DISTINCT ON (b.id) b.id, s.team1_id AS k1, ((s.team1_bid + s.team1_ask) / 2) / (((s.team1_bid + s.team1_ask) / 2) + ((s.team2_bid + s.team2_ask) / 2)) AS f1
  FROM base b JOIN market_kickoff_snapshots s ON s.match_id = b.match_id
  WHERE coalesce(s.tradeable, true) AND s.observed_at < b.real_start
    AND s.team1_bid > 0 AND s.team1_ask < 1 AND s.team2_bid > 0 AND s.team2_ask < 1 AND s.team1_bid <= s.team1_ask AND s.team2_bid <= s.team2_ask
    AND s.team1_ask - s.team1_bid <= 0.1 AND s.team2_ask - s.team2_bid <= 0.1
  ORDER BY b.id, s.observed_at DESC, s.id DESC
)
SELECT json_agg(json_build_object(
  'id', b.id, 'basis', b.basis, 'policy', b.policy, 'outcome', b.outcome, 'recordedAt', b.recorded_at, 'scheduledAt', b.scheduled_at,
  'realStart', b.real_start, 'odds', b.odds, 'p', b.p,
  'ask', coalesce(b.rq_ask, r.t_ask, 1 / b.odds), 'bid', coalesce(b.rq_bid, r.t_bid), 'askSize', b.rq_size,
  'otherAsk', r.o_ask, 'otherBid', r.o_bid, 'hasReferenceQuote', b.rq_ask IS NOT NULL,
  'closePick', CASE WHEN coalesce(t.k1, s.k1) IS NULL THEN NULL WHEN coalesce(t.k1, s.k1) = b.picked_team_id THEN coalesce(t.f1, s.f1) ELSE 1 - coalesce(t.f1, s.f1) END,
  'closeSource', CASE WHEN t.id IS NOT NULL THEN 'tick' WHEN s.id IS NOT NULL THEN 'snapshot_t30' END
) ORDER BY b.recorded_at) AS rows
FROM base b LEFT JOIN rec r ON r.id = b.id LEFT JOIN tick t ON t.id = b.id LEFT JOIN snap s ON s.id = b.id
