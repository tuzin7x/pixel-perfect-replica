-- Coorte prospectiva pós-correção do dataset do ML (emenda de 2026-11-14, revisão da r6).
-- Espelho de src/lib/engine/post-fix-cohort.ts. As constantes abaixo são fixadas por teste
-- (post-fix-cohort.test.ts). SOMENTE LEITURA: nada é regravado.
-- As linhas fora da coorte continuam no banco e ficam apenas fora da leitura, com o motivo.
--
--   newServedAt       = '2026-11-14T19:18:38Z'   deploy ac7da3d2 já servido (562f59ca ainda servido às 19:18:15Z)
--   firstPostFixRunId = 43631415070              1ª execução do cs2-ml.yml criada depois da publicação (#177)
--   lastPreFixRunId   = 43629837140              última criada antes (#176, terminou 19:03:55Z)
--   mlRev             = 'r6-2026-11-14'          revisão das versões ML treinadas no histórico completo
--   champion          = 'elo-series-v1/k24'      referência pareada (SHADOW_CHAMPION)
--
-- Regra: o histórico é lido uma vez, no INÍCIO da execução. Por isso quem decide a coorte é a execução que
-- gravou a linha (inputs.run.runId), não o nome da versão. As sombras contextual-critic-v1/* e
-- lgbm-players-v1 (e sua base) têm o mesmo nome antes e depois da correção.

-- 1) Status de cada linha (ML com registro de versão e sombras contextuais), por grupo.
WITH fix AS (
  SELECT '2026-11-14T19:18:38Z'::timestamptz AS served_at, 43631415070::bigint AS first_run, 'r6-2026-11-14'::text AS rev
), r AS (
  SELECT sf.id, sf.match_id, sf.model_version, sf.created_at, v.family, v.params->>'rev' AS rev,
    CASE WHEN sf.inputs->'run'->>'runId' ~ '^[0-9]{1,19}$' THEN (sf.inputs->'run'->>'runId')::bigint END AS run_id,
    sf.inputs->'run'->>'codeSha' AS code_sha, sf.inputs->'run'->>'dataHash' AS data_hash
  FROM shadow_forecasts sf LEFT JOIN ml_model_versions v ON v.version = sf.model_version
  WHERE sf.model_version LIKE 'contextual-critic-v1/%' OR sf.model_version LIKE 'lgbm-players-v1%' OR v.version IS NOT NULL
), tagged AS (
  SELECT r.*, CASE
    WHEN r.run_id IS NULL THEN 'sem_run'
    WHEN r.run_id < fix.first_run THEN 'run_anterior_a_correcao'
    WHEN r.created_at < fix.served_at THEN 'gravada_antes_da_publicacao'
    WHEN r.family IS NOT NULL AND r.rev IS DISTINCT FROM fix.rev THEN 'revisao_diferente'
  END AS exclusion
  FROM r CROSS JOIN fix
)
SELECT coalesce(family || ' ' || coalesce(rev, '(sem rev)'), model_version) AS grupo, coalesce(exclusion, 'na_coorte') AS status,
  count(*) AS linhas, count(DISTINCT match_id) AS jogos, min(created_at) AS primeira, max(created_at) AS ultima,
  string_agg(DISTINCT left(code_sha, 12), ',') AS code_shas, min(run_id) AS run_min, max(run_id) AS run_max
FROM tagged GROUP BY 1, 2 ORDER BY 1, 2;

-- 2) Pares com o campeão: 1ª linha por (família ML ou nome da sombra, jogo), as duas liquidadas,
--    campeão orientado aos times da linha, em ordem do resultado conhecido (como paired_rows no Python).
WITH fix AS (
  SELECT '2026-11-14T19:18:38Z'::timestamptz AS served_at, 43631415070::bigint AS first_run, 'r6-2026-11-14'::text AS rev
), r AS (
  SELECT sf.*, v.family, v.params->>'rev' AS rev,
    CASE WHEN sf.inputs->'run'->>'runId' ~ '^[0-9]{1,19}$' THEN (sf.inputs->'run'->>'runId')::bigint END AS run_id
  FROM shadow_forecasts sf LEFT JOIN ml_model_versions v ON v.version = sf.model_version
  WHERE sf.model_version LIKE 'contextual-critic-v1/%' OR v.version IS NOT NULL
), cohort AS (
  SELECT r.* FROM r CROSS JOIN fix
  WHERE r.run_id IS NOT NULL AND r.run_id >= fix.first_run AND r.created_at >= fix.served_at
    AND (r.family IS NULL OR r.rev = fix.rev)
), first_rows AS (
  SELECT DISTINCT ON (coalesce(family, model_version), match_id) *
  FROM cohort ORDER BY coalesce(family, model_version), match_id, created_at, model_version
), champ AS (
  SELECT DISTINCT ON (match_id) match_id, team1_id, team2_id, team1_prob, outcome, team1_won, settled_at
  FROM shadow_forecasts WHERE model_version = 'elo-series-v1/k24' ORDER BY match_id, created_at
)
SELECT f.match_id, coalesce(f.family, f.model_version) AS grupo, f.model_version, f.team1_prob AS p, f.team1_won::int AS y,
  CASE WHEN c.team1_id = f.team1_id AND c.team2_id = f.team2_id THEN c.team1_prob
       WHEN c.team1_id = f.team2_id AND c.team2_id = f.team1_id THEN 1 - c.team1_prob END AS q,
  greatest(f.settled_at, c.settled_at) AS conhecido
FROM first_rows f JOIN champ c ON c.match_id = f.match_id
WHERE f.outcome = 'settled' AND c.outcome = 'settled' AND f.team1_won IS NOT NULL AND c.team1_won IS NOT NULL
  AND ((c.team1_id = f.team1_id AND c.team2_id = f.team2_id) OR (c.team1_id = f.team2_id AND c.team2_id = f.team1_id))
ORDER BY conhecido, f.match_id, grupo;

-- 3) Sombra de forma dos jogadores (pré-registro de 2026-11-11): lgbm-players-v1 contra a própria base,
--    as DUAS linhas da coorte (a base sai do mesmo dataset), liquidadas e pareadas pelo jogo.
WITH fix AS (
  SELECT '2026-11-14T19:18:38Z'::timestamptz AS served_at, 43631415070::bigint AS first_run
), r AS (
  SELECT sf.*, CASE WHEN sf.inputs->'run'->>'runId' ~ '^[0-9]{1,19}$' THEN (sf.inputs->'run'->>'runId')::bigint END AS run_id
  FROM shadow_forecasts sf WHERE sf.model_version IN ('lgbm-players-v1', 'lgbm-players-v1/base')
), cohort AS (
  SELECT r.* FROM r CROSS JOIN fix WHERE r.run_id IS NOT NULL AND r.run_id >= fix.first_run AND r.created_at >= fix.served_at
), m AS (SELECT DISTINCT ON (match_id) * FROM cohort WHERE model_version = 'lgbm-players-v1' ORDER BY match_id, created_at),
b AS (SELECT DISTINCT ON (match_id) * FROM cohort WHERE model_version = 'lgbm-players-v1/base' ORDER BY match_id, created_at)
SELECT m.match_id, m.team1_prob AS p, m.team1_won::int AS y,
  CASE WHEN b.team1_id = m.team1_id AND b.team2_id = m.team2_id THEN b.team1_prob
       WHEN b.team1_id = m.team2_id AND b.team2_id = m.team1_id THEN 1 - b.team1_prob END AS q,
  greatest(m.settled_at, b.settled_at) AS conhecido
FROM m JOIN b ON b.match_id = m.match_id
WHERE m.outcome = 'settled' AND b.outcome = 'settled' AND m.team1_won IS NOT NULL AND b.team1_won IS NOT NULL
  AND ((b.team1_id = m.team1_id AND b.team2_id = m.team2_id) OR (b.team1_id = m.team2_id AND b.team2_id = m.team1_id))
ORDER BY conhecido, m.match_id;
