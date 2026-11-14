-- Reconciliação do placar por população e instante (revisão da r6, 2026-11-14). SOMENTE LEITURA.
-- Resultado comentado em docs/research/placar-populacoes-2026-11-14.md.
--
-- Populações (código de origem entre parênteses):
--   P0  todos os escolhidos ............ picked_team_id IS NOT NULL (qualquer kind, com ou sem odd)
--   P1  landing pública ................ P0 AND reference_odds > 1 (src/lib/public-stats.functions.ts, getPublicBotStats)
--   P2  oficiais de modelo ............. kind = 'recorded_model' AND basis IN (model, moderate, consensus, ml, ensemble)
--                                        (src/lib/frozen-bot-pick.ts, src/lib/opinion-ledger-view.ts)
--   P3  oficiais com odd ............... P2 AND reference_odds > 1 (o "36–24" do relatório das ~17h)
--   P4a preliminares/exploratórios c/odd P0 AND reference_odds > 1 AND kind <> 'recorded_model' (os "13 preliminares" da landing)
--   P4b preliminares/exploratórios ...... P0 AND kind <> 'recorded_model'
--   P5  oficiais com odd e probabilidade  P3 AND inputs.probability1 numérico em (0,1) AND recorded_at < scheduled_at
--                                        (recordedOpinionProbability), base das métricas
--   A1  abstenções oficiais ............. kind = 'recorded_model' AND outcome = 'abstained'
--   A2  abstenções (todas) .............. outcome = 'abstained'
--   (banner contra o mercado, src/lib/market-reality.functions.ts: P2 decididos com fechamento R47, mesmo sem odd no registro)
--
-- Estado "no instante T": a linha entra se recorded_at <= T. Vale won/lost/void se settled_at <= T,
-- senão pending. 'abstained' conta desde o registro. Em 14/11 nenhum won/lost/void tinha settled_at nulo.

-- Q1. Inventário atual por kind/basis/outcome/odd.
SELECT kind, basis, coalesce(outcome, '(null)') AS outcome, (picked_team_id IS NOT NULL) AS picked, (reference_odds > 1) AS has_odd,
  count(*) AS n, count(*) FILTER (WHERE outcome IN ('won','lost','void') AND settled_at IS NULL) AS decided_without_settled_at
FROM pregame_opinions GROUP BY 1, 2, 3, 4, 5 ORDER BY 1, 2, 3, 4, 5;

-- Q2. Janelas em que cada placar valeu (acumulado ordenado por settled_at).
WITH d AS (
  SELECT 'P1 landing' AS pop, settled_at, sum((outcome = 'won')::int) OVER w AS cw, sum((outcome = 'lost')::int) OVER w AS cl,
    lead(settled_at) OVER (ORDER BY settled_at, id) AS nxt
  FROM pregame_opinions WHERE picked_team_id IS NOT NULL AND reference_odds > 1 AND outcome IN ('won','lost')
  WINDOW w AS (ORDER BY settled_at, id ROWS UNBOUNDED PRECEDING)
), o AS (
  SELECT id, outcome, settled_at, coalesce(reference_odds > 1, false) AS odd FROM pregame_opinions
  WHERE kind = 'recorded_model' AND basis IN ('model','moderate','consensus','ml','ensemble') AND outcome IN ('won','lost')
), p3 AS (
  SELECT 'P3 oficiais com odd' AS pop, settled_at, sum((outcome = 'won')::int) OVER w AS cw, sum((outcome = 'lost')::int) OVER w AS cl,
    lead(settled_at) OVER (ORDER BY settled_at, id) AS nxt FROM o WHERE odd WINDOW w AS (ORDER BY settled_at, id ROWS UNBOUNDED PRECEDING)
), p2 AS (
  SELECT 'P2 oficiais' AS pop, settled_at, sum((outcome = 'won')::int) OVER w AS cw, sum((outcome = 'lost')::int) OVER w AS cl,
    lead(settled_at) OVER (ORDER BY settled_at, id) AS nxt FROM o WINDOW w AS (ORDER BY settled_at, id ROWS UNBOUNDED PRECEDING)
)
SELECT pop, cw, cl, settled_at AS de, nxt AS ate FROM d WHERE (cw, cl) IN ((39, 27), (45, 32))
UNION ALL SELECT pop, cw, cl, settled_at, nxt FROM p3 WHERE (cw, cl) IN ((35, 24), (36, 24), (37, 27))
UNION ALL SELECT pop, cw, cl, settled_at, nxt FROM p2 WHERE (cw, cl) IN ((116, 64), (117, 64), (118, 67))
ORDER BY 1, 4;

-- Q3. Tabela por instante e população (vitórias, derrotas, pendentes, anuladas, abstenções).
WITH ts(label, t) AS (VALUES
  ('a 13/11 23:59:59Z', '2026-11-13 23:59:59+00'::timestamptz),
  ('b 14/11 17:00:00Z', '2026-11-14 17:00:00+00'::timestamptz),
  ('b2 14/11 18:00:00Z', '2026-11-14 18:00:00+00'::timestamptz),
  ('c 14/11 19:52:34Z', '2026-11-14 19:52:34+00'::timestamptz),
  ('d agora', now())),
o AS (SELECT *, (picked_team_id IS NOT NULL) AS picked, coalesce(reference_odds > 1, false) AS odd,
  (kind = 'recorded_model' AND basis IN ('model','moderate','consensus','ml','ensemble')) AS official FROM pregame_opinions),
f AS (SELECT o.*, v.pop FROM o CROSS JOIN LATERAL (VALUES
  ('P0 todos escolhidos', o.picked),
  ('P1 landing = escolhidos com odd', o.picked AND o.odd),
  ('P2 oficiais (sem filtro de odd)', o.official),
  ('P3 oficiais com odd', o.official AND o.odd),
  ('P4a preliminares/exploratorios com odd', o.picked AND o.odd AND o.kind <> 'recorded_model'),
  ('P4b preliminares/exploratorios todos', o.picked AND o.kind <> 'recorded_model'),
  ('A1 abstencoes oficiais', o.kind = 'recorded_model' AND o.outcome = 'abstained'),
  ('A2 abstencoes todas', o.outcome = 'abstained')) AS v(pop, inpop) WHERE v.inpop)
SELECT ts.label, f.pop,
  count(*) FILTER (WHERE outcome = 'won' AND settled_at <= ts.t) AS won,
  count(*) FILTER (WHERE outcome = 'lost' AND settled_at <= ts.t) AS lost,
  count(*) FILTER (WHERE outcome NOT IN ('won','lost','void','abstained') OR (outcome IN ('won','lost','void') AND (settled_at IS NULL OR settled_at > ts.t))) AS pending,
  count(*) FILTER (WHERE outcome = 'void' AND settled_at <= ts.t) AS void,
  count(*) FILTER (WHERE outcome = 'abstained') AS abstained,
  count(*) AS rows_recorded
FROM ts JOIN f ON f.recorded_at <= ts.t
GROUP BY ts.label, f.pop ORDER BY ts.label, f.pop;

-- Q4. Detalhamento de P3 e P4a por kind, base, política, revisão do ML e formato.
WITH ts(label, t) AS (VALUES ('medicao 18:00Z', '2026-11-14 18:00:00+00'::timestamptz), ('agora', now())),
o AS (SELECT o.*, m.format, coalesce(o.inputs->>'policyVersion', 'p0') AS pv,
  CASE WHEN o.basis = 'ml' THEN coalesce(o.inputs->>'mlRev', '(sem rev)') ELSE '-' END AS rev,
  (o.kind = 'recorded_model' AND o.basis IN ('model','moderate','consensus','ml','ensemble')) AS official
  FROM pregame_opinions o LEFT JOIN matches m ON m.id = o.match_id
  WHERE o.picked_team_id IS NOT NULL AND o.reference_odds > 1),
s AS (SELECT ts.label, o.*, CASE WHEN o.outcome IN ('won','lost','void') AND o.settled_at <= ts.t THEN o.outcome ELSE 'pending' END AS st
  FROM ts JOIN o ON o.recorded_at <= ts.t)
SELECT label, CASE WHEN official THEN 'P3 oficial' ELSE 'P4a preliminar' END AS pop, kind, basis, pv, rev, format,
  count(*) FILTER (WHERE st = 'won') AS won, count(*) FILTER (WHERE st = 'lost') AS lost,
  count(*) FILTER (WHERE st = 'pending') AS pending, count(*) FILTER (WHERE st = 'void') AS void
FROM s GROUP BY GROUPING SETS ((label, official, kind), (label, official, basis), (label, official, pv), (label, official, rev), (label, official, format))
ORDER BY label DESC, pop, kind NULLS LAST, basis NULLS LAST, pv NULLS LAST, rev NULLS LAST, format NULLS LAST;

-- Q5. Métricas em P5 (oficiais com odd e probabilidade): Brier e log loss do modelo e do preço de referência gravado
--     (1/odd do lado escolhido, SEM tirar margem, porque só há o preço de um lado), e ROI simulado com aposta fixa
--     na odd gravada (não é execução real).
WITH base AS (
  SELECT o.id, o.basis, coalesce(o.inputs->>'policyVersion', 'p0') AS pv, o.settled_at,
    CASE WHEN o.picked_team_id = o.team1_id THEN (o.inputs->>'probability1')::float ELSE 1 - (o.inputs->>'probability1')::float END AS p,
    (o.outcome = 'won')::int AS y, 1.0 / o.reference_odds::float AS q, o.reference_odds::float AS odds
  FROM pregame_opinions o
  WHERE o.kind = 'recorded_model' AND o.basis IN ('model','moderate','consensus','ml','ensemble') AND o.reference_odds > 1
    AND o.outcome IN ('won','lost') AND jsonb_typeof(o.inputs->'probability1') = 'number' AND o.recorded_at < o.scheduled_at
    AND (o.inputs->>'probability1')::float > 0 AND (o.inputs->>'probability1')::float < 1
), ts(label, t) AS (VALUES ('medicao 14/11 18:00Z', '2026-11-14 18:00:00+00'::timestamptz), ('agora', now())),
grp AS (SELECT ts.label, 'P5 oficiais com odd e prob.' AS g, b.* FROM ts JOIN base b ON b.settled_at <= ts.t
  UNION ALL SELECT 'agora', CASE WHEN pv = 'p0' THEN 'politica p0' WHEN pv IN ('p8-2026-11-11','p9-2026-11-13','p10-2026-11-13') THEN 'politicas p8-p10' ELSE 'politicas p3-p7' END, b.* FROM base b
  UNION ALL SELECT 'agora', 'base ' || basis, b.* FROM base b)
SELECT label, g, count(*) AS n, sum(y) AS won, round(avg(p)::numeric, 4) AS mean_p, round(avg(q)::numeric, 4) AS mean_q,
  round(avg((p - y)^2)::numeric, 4) AS brier_model, round(avg(-(y * ln(p) + (1 - y) * ln(1 - p)))::numeric, 4) AS ll_model,
  round(avg((q - y)^2)::numeric, 4) AS brier_ref, round(avg(-(y * ln(q) + (1 - y) * ln(1 - q)))::numeric, 4) AS ll_ref,
  round(avg(CASE WHEN y = 1 THEN odds - 1 ELSE -1 END)::numeric, 4) AS roi
FROM grp GROUP BY label, g ORDER BY label DESC, g;

-- Q6. IC95 por bootstrap DETERMINÍSTICO (B = 20 000, sorteio por hashtext, reproduzível) do ROI e da diferença de
--     Brier modelo − preço de referência em P5.
WITH base AS (
  SELECT o.id, o.settled_at,
    CASE WHEN o.picked_team_id = o.team1_id THEN (o.inputs->>'probability1')::float ELSE 1 - (o.inputs->>'probability1')::float END AS p,
    (o.outcome = 'won')::int AS y, 1.0 / o.reference_odds::float AS q, o.reference_odds::float AS odds
  FROM pregame_opinions o
  WHERE o.kind = 'recorded_model' AND o.basis IN ('model','moderate','consensus','ml','ensemble') AND o.reference_odds > 1
    AND o.outcome IN ('won','lost') AND jsonb_typeof(o.inputs->'probability1') = 'number' AND o.recorded_at < o.scheduled_at
    AND (o.inputs->>'probability1')::float > 0 AND (o.inputs->>'probability1')::float < 1
), ts(label, t) AS (VALUES ('medicao 14/11 18:00Z', '2026-11-14 18:00:00+00'::timestamptz), ('agora', now())),
pop AS (SELECT ts.label, b.id, CASE WHEN b.y = 1 THEN b.odds - 1 ELSE -1 END AS roi_i, (b.p - b.y)^2 - (b.q - b.y)^2 AS dbrier_i,
  row_number() OVER (PARTITION BY ts.label ORDER BY b.id) AS i, count(*) OVER (PARTITION BY ts.label) AS n
  FROM ts JOIN base b ON b.settled_at <= ts.t),
sizes AS (SELECT DISTINCT label, n FROM pop),
boot AS (
  SELECT s.label, g, avg(p2.roi_i) AS m_roi, avg(p2.dbrier_i) AS m_db
  FROM sizes s CROSS JOIN generate_series(1, 20000) g CROSS JOIN LATERAL generate_series(1, s.n::int) k
  JOIN pop p2 ON p2.label = s.label AND p2.i = 1 + mod(hashtext(g::text || ':' || k::text)::bigint + 2147483648, s.n)
  GROUP BY s.label, g)
SELECT label, count(*) AS replicates,
  round(percentile_cont(0.025) WITHIN GROUP (ORDER BY m_roi)::numeric, 4) AS roi_lo95, round(percentile_cont(0.975) WITHIN GROUP (ORDER BY m_roi)::numeric, 4) AS roi_hi95,
  round(percentile_cont(0.025) WITHIN GROUP (ORDER BY m_db)::numeric, 4) AS dbrier_lo95, round(percentile_cont(0.975) WITHIN GROUP (ORDER BY m_db)::numeric, 4) AS dbrier_hi95
FROM boot GROUP BY label ORDER BY label DESC;

-- Q7a. CLV contra o fechamento R47 (último tick negociável até 30 min antes do início real, spread <= 0,10 nos dois lados,
--      sem margem, com o snapshot T-30 como reserva): odd gravada × preço justo de fechamento − 1 (definição do ledger
--      de papel, engine/value-ledger.ts clv). Reconstrução em SQL da regra de engine/market-close.ts.
WITH base AS (
  SELECT o.id, o.match_id, o.picked_team_id, o.settled_at, o.reference_odds::float AS odds, (o.outcome = 'won')::int AS y, m.scheduled_at AS real_start,
    CASE WHEN o.picked_team_id = o.team1_id THEN (o.inputs->>'probability1')::float ELSE 1 - (o.inputs->>'probability1')::float END AS p
  FROM pregame_opinions o JOIN matches m ON m.id = o.match_id
  WHERE o.kind = 'recorded_model' AND o.basis IN ('model','moderate','consensus','ml','ensemble') AND o.reference_odds > 1
    AND o.outcome IN ('won','lost') AND jsonb_typeof(o.inputs->'probability1') = 'number' AND o.recorded_at < o.scheduled_at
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
), c AS (
  SELECT b.*, coalesce(t.k1, s.k1) AS k1, coalesce(t.f1, s.f1)::float AS f1, CASE WHEN t.id IS NOT NULL THEN 'tick' WHEN s.id IS NOT NULL THEN 'snapshot_t30' END AS src
  FROM base b LEFT JOIN tick t ON t.id = b.id LEFT JOIN snap s ON s.id = b.id
), w AS (SELECT c.*, (CASE WHEN c.k1 = c.picked_team_id THEN c.f1 ELSE 1 - c.f1 END)::float AS close_pick FROM c WHERE c.f1 IS NOT NULL),
ts(label, t) AS (VALUES ('medicao 14/11 18:00Z', '2026-11-14 18:00:00+00'::timestamptz), ('agora', now()))
SELECT ts.label, count(*) AS n_with_close, count(*) FILTER (WHERE src = 'tick') AS from_tick, count(*) FILTER (WHERE src = 'snapshot_t30') AS from_snapshot,
  sum(y) AS won, round(avg(close_pick * odds - 1)::numeric, 4) AS clv_mean, round((stddev_samp(close_pick * odds - 1) / sqrt(count(*)))::numeric, 4) AS clv_se,
  round(avg((p - y)^2)::numeric, 4) AS brier_model, round(avg((close_pick - y)^2)::numeric, 4) AS brier_close,
  round(avg(-(y * ln(p) + (1 - y) * ln(1 - p)))::numeric, 4) AS ll_model, round(avg(-(y * ln(close_pick) + (1 - y) * ln(1 - close_pick)))::numeric, 4) AS ll_close
FROM ts JOIN w ON w.settled_at <= ts.t GROUP BY ts.label ORDER BY ts.label DESC;

-- Q7b. "CLV" de movimento de linha do painel de qualidade (engine/clv.ts pickClvFromTicks): preço médio do lado
--      escolhido no último tick antes do início / preço médio no 1º tick a partir do registro − 1 (>= 2 ticks e
--      >= 10 min entre eles). Mede o movimento do mercado depois do palpite, não o preço pago.
WITH base AS (
  SELECT o.id, o.match_id, o.picked_team_id, o.settled_at, o.recorded_at, o.scheduled_at
  FROM pregame_opinions o
  WHERE o.kind = 'recorded_model' AND o.basis IN ('model','moderate','consensus','ml','ensemble') AND o.reference_odds > 1
    AND o.outcome IN ('won','lost') AND jsonb_typeof(o.inputs->'probability1') = 'number' AND o.recorded_at < o.scheduled_at
), sides AS (
  SELECT b.id, k.observed_at AS at, k.id AS kid,
    CASE WHEN k.team1_id = b.picked_team_id THEN k.team1_bid ELSE k.team2_bid END AS bid,
    CASE WHEN k.team1_id = b.picked_team_id THEN k.team1_ask ELSE k.team2_ask END AS ask
  FROM base b JOIN polymarket_odds_ticks k ON k.match_id = b.match_id WHERE k.observed_at < b.scheduled_at
), mids AS (SELECT id, at, kid, (bid + ask) / 2.0 AS mid FROM sides WHERE bid > 0 AND ask < 1 AND bid <= ask AND ask - bid <= 0.1),
openc AS (
  SELECT b.id, b.settled_at,
    (SELECT m.mid FROM mids m WHERE m.id = b.id AND m.at >= b.recorded_at ORDER BY m.at, m.kid LIMIT 1) AS open_after,
    (SELECT m.at FROM mids m WHERE m.id = b.id AND m.at >= b.recorded_at ORDER BY m.at, m.kid LIMIT 1) AS open_after_at,
    (SELECT m.mid FROM mids m WHERE m.id = b.id AND m.at < b.recorded_at ORDER BY m.at DESC, m.kid DESC LIMIT 1) AS open_before,
    (SELECT m.at FROM mids m WHERE m.id = b.id AND m.at < b.recorded_at ORDER BY m.at DESC, m.kid DESC LIMIT 1) AS open_before_at,
    (SELECT m.mid FROM mids m WHERE m.id = b.id ORDER BY m.at DESC, m.kid DESC LIMIT 1) AS close_mid,
    (SELECT m.at FROM mids m WHERE m.id = b.id ORDER BY m.at DESC, m.kid DESC LIMIT 1) AS close_at,
    (SELECT count(*) FROM mids m WHERE m.id = b.id) AS n_ticks
  FROM base b
), ok AS (
  SELECT id, settled_at, coalesce(open_after, open_before)::float AS open_mid, close_mid::float AS close_mid
  FROM openc WHERE n_ticks >= 2 AND coalesce(open_after, open_before) IS NOT NULL
    AND close_at - coalesce(open_after_at, open_before_at) >= interval '10 minutes'
), ts(label, t) AS (VALUES ('medicao 14/11 18:00Z', '2026-11-14 18:00:00+00'::timestamptz), ('agora', now()))
SELECT ts.label, count(*) AS n, round(avg(close_mid / open_mid - 1)::numeric, 4) AS clv_line_move_mean,
  round((stddev_samp(close_mid / open_mid - 1) / sqrt(count(*)))::numeric, 4) AS se, count(*) FILTER (WHERE close_mid > open_mid) AS beat
FROM ts JOIN ok ON ok.settled_at <= ts.t GROUP BY ts.label ORDER BY ts.label DESC;
