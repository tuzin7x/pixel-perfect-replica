-- CS2 prediction gap root-cause triage (read-only, point-in-time safe).
-- Diagnose missing forecasts without fabricating or backdating predictions.
-- Execute via authorized SQL console; do not treat every row as eligible for a pick.
WITH upcoming AS (
 SELECT m.id, m.scheduled_at, m.format, m.status::text AS status,
        m.team1_id, m.team2_id, m.created_at AS match_discovered_at,
        m.fetched_at AS match_last_fetched_at,
        (SELECT count(*) FROM public.predictions p WHERE p.match_id=m.id) AS total_predictions,
        (SELECT count(*) FROM public.predictions p
         WHERE p.match_id=m.id AND p.is_pre_match IS TRUE
           AND p.created_at<m.scheduled_at) AS timely_predictions,
        (SELECT count(*) FROM public.bot_picks b
         WHERE b.match_id=m.id AND b.created_at<m.scheduled_at) AS timely_picks
 FROM public.matches m
 WHERE m.status::text='upcoming'
   AND m.scheduled_at>=now() AND m.scheduled_at<now()+interval '24 hours'
)
SELECT id, scheduled_at, format, status, match_discovered_at, match_last_fetched_at,
       total_predictions, timely_predictions, timely_picks,
       CASE
        WHEN team1_id IS NULL OR team2_id IS NULL THEN 'WAITING_FOR_OPPONENTS'
        WHEN timely_predictions=0 AND total_predictions>0 THEN 'PREDICTIONS_EXIST_BUT_NOT_TIMELY'
        WHEN timely_predictions=0 THEN 'NO_PREDICTION_INVESTIGATE_PIPELINE'
        WHEN timely_picks=0 THEN 'PREDICTION_EXISTS_CHECK_ABSTENTION'
        ELSE 'COVERED'
       END AS diagnosis
FROM upcoming
ORDER BY (timely_predictions=0 AND team1_id IS NOT NULL AND team2_id IS NOT NULL) DESC,
         scheduled_at,id;

-- Check ingestion and prediction-agent execution freshness independently.
SELECT job_type, status, count(*) AS runs,
       max(started_at) AS last_started_at,
       max(finished_at) AS last_finished_at,
       count(*) FILTER (WHERE status='error') AS errors
FROM public.data_sync_logs
WHERE started_at>now()-interval '24 hours'
  AND (job_type LIKE 'scheduled_%' OR job_type IN ('model_agents','candidate_discovery'))
GROUP BY job_type,status
ORDER BY job_type,status;

-- A zero count here is necessary but not sufficient to prove settlement correctness.
SELECT b.id AS pick_id,b.match_id,b.outcome,m.status,b.created_at,b.settled_at
FROM public.bot_picks b JOIN public.matches m ON m.id=b.match_id
WHERE m.status::text='finished' AND b.outcome::text='pending'
ORDER BY b.created_at DESC LIMIT 100;
