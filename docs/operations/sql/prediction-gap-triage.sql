-- Prediction coverage triage. Read-only; run against production via an authorized SQL console.
-- IMPORTANT: postponed matches are excluded from the actionable denominator.
-- "Missing" is a diagnostic state, not evidence that the model should issue a pick.
WITH upcoming AS (
  SELECT m.id, m.scheduled_at, m.format, m.status, m.team1_id, m.team2_id
  FROM public.matches m
  WHERE m.scheduled_at >= now()
    AND m.scheduled_at < now() + interval '24 hours'
    AND m.status::text = 'upcoming'
),
coverage AS (
  SELECT u.*,
    EXISTS (
      SELECT 1 FROM public.predictions p
      WHERE p.match_id = u.id AND p.is_pre_match IS TRUE
        AND p.created_at < u.scheduled_at
    ) AS has_timely_prediction,
    EXISTS (
      SELECT 1 FROM public.bot_picks b
      WHERE b.match_id = u.id AND b.created_at < u.scheduled_at
    ) AS has_timely_pick
  FROM upcoming u
)
SELECT id, scheduled_at, format, status,
       team1_id IS NOT NULL AND team2_id IS NOT NULL AS teams_known,
       has_timely_prediction, has_timely_pick,
       CASE
         WHEN team1_id IS NULL OR team2_id IS NULL THEN 'awaiting_teams'
         WHEN NOT has_timely_prediction THEN 'investigate_prediction_pipeline'
         WHEN NOT has_timely_pick THEN 'inspect_pick_eligibility_or_abstention'
         ELSE 'covered'
       END AS triage
FROM coverage
ORDER BY scheduled_at, id;

-- Coverage summary, excluding postponed/finished games.
WITH upcoming AS (
 SELECT id, scheduled_at, format, team1_id, team2_id
 FROM public.matches
 WHERE scheduled_at >= now()
   AND scheduled_at < now() + interval '24 hours'
   AND status::text = 'upcoming'
)
SELECT format,
 count(*) AS upcoming_matches,
 count(*) FILTER (WHERE team1_id IS NOT NULL AND team2_id IS NOT NULL) AS known_opponents,
 count(*) FILTER (WHERE EXISTS (
   SELECT 1 FROM public.predictions p WHERE p.match_id = upcoming.id
   AND p.is_pre_match IS TRUE AND p.created_at < upcoming.scheduled_at
 )) AS timely_predictions,
 count(*) FILTER (WHERE EXISTS (
   SELECT 1 FROM public.bot_picks b WHERE b.match_id = upcoming.id
   AND b.created_at < upcoming.scheduled_at
 )) AS timely_picks
FROM upcoming GROUP BY format ORDER BY format;

-- Check that no finalized games retain unsettled official picks.
SELECT b.id AS pick_id, b.match_id, m.status, b.outcome, b.created_at,
       b.scheduled_at, b.settled_at
FROM public.bot_picks b
JOIN public.matches m ON m.id = b.match_id
WHERE m.status::text = 'finished'
  AND b.outcome::text = 'pending'
ORDER BY b.created_at DESC LIMIT 100;
