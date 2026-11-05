-- READ ONLY. Run on the CURRENT authorized production backend, not an old copy.
-- No provider calls, job leases, identity writes, migrations or model changes.
-- Capture the backend/cutoff with the output so a later run is not confused with it.
BEGIN READ ONLY;
SELECT current_database() AS database_name, current_timestamp AS checked_at_utc;

WITH upcoming AS (
  SELECT id, scheduled_at, team1_id, team2_id
  FROM public.matches
  WHERE status = 'upcoming'
    AND scheduled_at > current_timestamp
    AND scheduled_at <= current_timestamp + interval '48 hours'
), teams_in_window AS (
  SELECT team_id, min(scheduled_at) AS first_kickoff_utc, count(DISTINCT id) AS fixtures
  FROM (
    SELECT id, scheduled_at, team1_id AS team_id FROM upcoming
    UNION ALL
    SELECT id, scheduled_at, team2_id AS team_id FROM upcoming
  ) sides
  WHERE team_id IS NOT NULL
  GROUP BY team_id
), links AS (
  SELECT entity_id, count(*) AS link_count,
    array_agg(external_id ORDER BY external_id) AS liquipedia_page_ids
  FROM public.external_ids
  WHERE source_id = 'liquipedia' AND entity_type = 'team'
  GROUP BY entity_id
)
SELECT t.id AS team_id, t.name AS team_name, w.first_kickoff_utc, w.fixtures,
  coalesce(l.link_count, 0) AS link_count,
  coalesce(l.liquipedia_page_ids, ARRAY[]::text[]) AS liquipedia_page_ids,
  CASE WHEN coalesce(l.link_count, 0) = 0 THEN 'pending_link'
    WHEN l.link_count = 1 THEN 'existing_link_requires_identity_review'
    ELSE 'conflicting_links' END AS link_state
FROM teams_in_window w
JOIN public.teams t ON t.id = w.team_id
LEFT JOIN links l ON l.entity_id = t.id
ORDER BY w.first_kickoff_utc, t.name, t.id;

SELECT id, status, enabled, last_sync_at, last_error
FROM public.data_sources WHERE id = 'liquipedia';

SELECT (SELECT count(*) FROM public.liquipedia_roster_snapshots) AS snapshots,
  (SELECT count(*) FROM public.liquipedia_roster_entries) AS entries,
  (SELECT count(*) FROM public.liquipedia_roster_cache) AS cache_rows;

SELECT id, status, started_at, finished_at, error_message, details
FROM public.data_sync_logs
WHERE source_id = 'liquipedia' AND job_type = 'liquipedia_roster_research'
ORDER BY started_at DESC, id DESC LIMIT 5;
ROLLBACK;
