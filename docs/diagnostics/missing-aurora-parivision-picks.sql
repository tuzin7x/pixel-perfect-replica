-- Diagnóstico somente leitura: palpites de Aurora e PARIVISION ausentes.
-- Confrontos confirmados pelo usuário: Aurora x G2 e PARIVISION x Liquid.
-- Executar no banco do projeto com uma sessão autorizada (ex.: Lovable).
-- Não cria palpites, não liquida resultados e não altera histórico.
-- Ajustar o intervalo abaixo se os jogos citados forem de outra data.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
SET LOCAL TIME ZONE 'UTC';

WITH bounds AS (
  SELECT '2026-11-01T00:00:00Z'::timestamptz AS since,
         '2026-11-05T00:00:00Z'::timestamptz AS until
), target_teams AS (
  SELECT id, name, source_id
  FROM public.teams
  WHERE name ILIKE '%aurora%' OR name ILIKE '%parivision%'
), target_matches AS (
  SELECT m.id, a.name AS team1, b.name AS team2,
         m.team1_id, m.team2_id, m.status, m.format, m.scheduled_at,
         m.team1_score, m.team2_score, m.winner_team_id,
         m.source_id, m.source_url, m.fetched_at
  FROM public.matches m
  LEFT JOIN public.teams a ON a.id = m.team1_id
  LEFT JOIN public.teams b ON b.id = m.team2_id
  CROSS JOIN bounds d
  WHERE (m.team1_id IN (SELECT id FROM target_teams)
      OR m.team2_id IN (SELECT id FROM target_teams))
    AND ((m.scheduled_at >= d.since AND m.scheduled_at < d.until)
      OR (m.scheduled_at IS NULL AND m.fetched_at >= d.since AND m.fetched_at < d.until))
), opinions AS (
  SELECT o.id, o.match_id, a.name AS team1, b.name AS team2,
         o.team1_id, o.team2_id, o.picked_team_id, p.name AS picked_team,
         o.recorded_at, o.scheduled_at, o.outcome, o.settled_at,
         o.winner_team_id, o.kind, o.basis, o.analysis_version,
         o.recorded_at < o.scheduled_at AS stored_before_planned_kickoff
  FROM public.pregame_opinions o
  LEFT JOIN public.teams a ON a.id = o.team1_id
  LEFT JOIN public.teams b ON b.id = o.team2_id
  LEFT JOIN public.teams p ON p.id = o.picked_team_id
  CROSS JOIN bounds d
  WHERE (o.team1_id IN (SELECT id FROM target_teams)
      OR o.team2_id IN (SELECT id FROM target_teams)
      OR o.match_id IN (SELECT id FROM target_matches))
    AND o.scheduled_at >= d.since AND o.scheduled_at < d.until
), bot_picks AS (
  SELECT b.id, b.mode, b.match_id, b.prediction_id,
         b.predicted_team_id, p.name AS picked_team,
         b.created_at, b.scheduled_at, b.outcome, b.settled_at,
         b.actual_winner_team_id, b.model_version,
         b.created_at < b.scheduled_at AS stored_before_planned_kickoff
  FROM public.bot_picks b
  LEFT JOIN public.teams p ON p.id = b.predicted_team_id
  CROSS JOIN bounds d
  WHERE (b.predicted_team_id IN (SELECT id FROM target_teams)
      OR b.match_id IN (SELECT id FROM target_matches))
    AND b.scheduled_at >= d.since AND b.scheduled_at < d.until
), signals AS (
  SELECT s.id, s.market_id, s.event_id, s.mode,
         s.team1_id, s.team2_id, s.team1_name, s.team2_name,
         s.picked_team_id, p.name AS picked_team,
         s.recorded_at, s.scheduled_at, s.outcome, s.settled_at,
         s.winner_team_id, s.matched_result_id, s.source,
         s.recorded_at < s.scheduled_at AS stored_before_planned_kickoff
  FROM public.bot_catalog_signals s
  LEFT JOIN public.teams p ON p.id = s.picked_team_id
  CROSS JOIN bounds d
  WHERE (s.team1_id IN (SELECT id FROM target_teams)
      OR s.team2_id IN (SELECT id FROM target_teams)
      OR s.team1_name ILIKE '%aurora%' OR s.team2_name ILIKE '%aurora%'
      OR s.team1_name ILIKE '%parivision%' OR s.team2_name ILIKE '%parivision%')
    AND s.scheduled_at >= d.since AND s.scheduled_at < d.until
), forecasts AS (
  SELECT p.id, p.match_id, p.created_at, p.model_version_id,
         p.is_pre_match, p.team1_win_prob, p.resolved_at,
         p.actual_winner_team_id,
         p.inputs_snapshot->>'team1Id' AS original_team1_id,
         p.inputs_snapshot->>'team2Id' AS original_team2_id,
         p.inputs_snapshot->>'fixtureScheduledAt' AS original_kickoff
  FROM public.predictions p
  WHERE p.match_id IN (SELECT id FROM target_matches)
     OR p.id IN (SELECT prediction_id FROM bot_picks)
)
SELECT jsonb_build_object(
  'scope_utc', (SELECT to_jsonb(d) FROM bounds d),
  'teams', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.name, t.id), '[]'::jsonb) FROM target_teams t),
  'official_matches', (SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.scheduled_at, m.id), '[]'::jsonb) FROM target_matches m),
  'pregame_opinions', (SELECT coalesce(jsonb_agg(to_jsonb(o) ORDER BY o.recorded_at, o.id), '[]'::jsonb) FROM opinions o),
  'bot_picks', (SELECT coalesce(jsonb_agg(to_jsonb(b) ORDER BY b.created_at, b.id), '[]'::jsonb) FROM bot_picks b),
  'bot_catalog_signals', (SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.recorded_at, s.id), '[]'::jsonb) FROM signals s),
  'predictions', (SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.created_at, p.id), '[]'::jsonb) FROM forecasts p)
) AS diagnosis;

ROLLBACK;
