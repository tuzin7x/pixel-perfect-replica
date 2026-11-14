-- Shadow scenarios: one match + one shadow per case.
CREATE OR REPLACE FUNCTION mk_case(tag int, OUT mid uuid, OUT sid uuid) LANGUAGE plpgsql AS $$
DECLARE t1 uuid := ('00000000-0000-0000-0000-' || lpad(tag::text, 12, '1'))::uuid; t2 uuid := ('00000000-0000-0000-0000-' || lpad(tag::text, 12, '2'))::uuid;
BEGIN
  INSERT INTO matches (team1_id, team2_id, scheduled_at, format, status) VALUES (t1, t2, date_trunc('second', now()) + interval '2 hours', 'BO3', 'upcoming') RETURNING id INTO mid;
  INSERT INTO shadow_forecasts (match_id, model_version, model_role, team1_id, team2_id, format, scheduled_at, data_cutoff_at, team1_prob, feature_hash)
    SELECT mid, 'm', 'challenger', t1, t2, 'BO3', scheduled_at, now() - interval '1 day', 0.6, 'h' FROM matches WHERE id = mid;
  SELECT id INTO sid FROM shadow_forecasts WHERE match_id = mid;
END $$;

-- a: finished 2-1 team1, settle team1 -> ok
DO $$ DECLARE c record; BEGIN c := mk_case(1);
  UPDATE matches SET status='finished', team1_score=2, team2_score=1 WHERE id=c.mid;
  PERFORM expect_sql('shadow:settle_official', format($q$UPDATE shadow_forecasts SET outcome='settled', winner_team_id=team1_id, team1_won=true, settle_reason='official_result' WHERE id=%L$q$, c.sid), true);
END $$;
-- b: wrong winner
DO $$ DECLARE c record; BEGIN c := mk_case(2);
  UPDATE matches SET status='finished', team1_score=2, team2_score=1 WHERE id=c.mid;
  PERFORM expect_sql('shadow:settle_wrong_winner', format($q$UPDATE shadow_forecasts SET outcome='settled', winner_team_id=team2_id, team1_won=false, settle_reason='official_result' WHERE id=%L$q$, c.sid), false);
END $$;
-- c: not finished
DO $$ DECLARE c record; BEGIN c := mk_case(3);
  UPDATE matches SET status='live', team1_score=1, team2_score=0 WHERE id=c.mid;
  PERFORM expect_sql('shadow:settle_not_finished', format($q$UPDATE shadow_forecasts SET outcome='settled', winner_team_id=team1_id, team1_won=true, settle_reason='official_result' WHERE id=%L$q$, c.sid), false);
END $$;
-- d: void without reason (cancelled)
DO $$ DECLARE c record; BEGIN c := mk_case(4);
  UPDATE matches SET status='cancelled' WHERE id=c.mid;
  PERFORM expect_sql('shadow:void_no_reason', format($q$UPDATE shadow_forecasts SET outcome='void', settle_reason=' ' WHERE id=%L$q$, c.sid), false);
  PERFORM expect_sql('shadow:void_cancelled', format($q$UPDATE shadow_forecasts SET outcome='void', settle_reason='cancelled' WHERE id=%L$q$, c.sid), true);
END $$;
-- e: void a regular finished game
DO $$ DECLARE c record; BEGIN c := mk_case(5);
  UPDATE matches SET status='finished', team1_score=0, team2_score=2 WHERE id=c.mid;
  PERFORM expect_sql('shadow:void_finished_same_kick', format($q$UPDATE shadow_forecasts SET outcome='void', settle_reason='kickoff_changed' WHERE id=%L$q$, c.sid), false);
  PERFORM expect_sql('shadow:settle_team2', format($q$UPDATE shadow_forecasts SET outcome='settled', winner_team_id=team2_id, team1_won=false, settle_reason='official_result' WHERE id=%L$q$, c.sid), true);
END $$;
-- f: kickoff moved 7h, finished -> void ok, settle refused
DO $$ DECLARE c record; BEGIN c := mk_case(6);
  UPDATE matches SET status='finished', team1_score=2, team2_score=0, scheduled_at=scheduled_at + interval '7 hours' WHERE id=c.mid;
  PERFORM expect_sql('shadow:settle_kick_moved_7h', format($q$UPDATE shadow_forecasts SET outcome='settled', winner_team_id=team1_id, team1_won=true, settle_reason='official_result' WHERE id=%L$q$, c.sid), false);
  PERFORM expect_sql('shadow:void_kick_moved_7h', format($q$UPDATE shadow_forecasts SET outcome='void', settle_reason='kickoff_changed' WHERE id=%L$q$, c.sid), true);
END $$;
-- g: kickoff moved 2h, finished -> settle ok (drift accepted)
DO $$ DECLARE c record; BEGIN c := mk_case(7);
  UPDATE matches SET status='finished', team1_score=2, team2_score=0, scheduled_at=scheduled_at - interval '1 hour' WHERE id=c.mid;
  PERFORM expect_sql('shadow:void_kick_drift_ok', format($q$UPDATE shadow_forecasts SET outcome='void', settle_reason='kickoff_changed' WHERE id=%L$q$, c.sid), false);
  PERFORM expect_sql('shadow:settle_kick_drift_ok', format($q$UPDATE shadow_forecasts SET outcome='settled', winner_team_id=team1_id, team1_won=true, settle_reason='official_result' WHERE id=%L$q$, c.sid), true);
END $$;
-- h: kickoff moved 7h but still upcoming -> void refused (wait)
DO $$ DECLARE c record; BEGIN c := mk_case(8);
  UPDATE matches SET scheduled_at=scheduled_at + interval '7 hours', status='postponed' WHERE id=c.mid;
  PERFORM expect_sql('shadow:void_kick_moved_not_finished', format($q$UPDATE shadow_forecasts SET outcome='void', settle_reason='kickoff_changed' WHERE id=%L$q$, c.sid), false);
END $$;
-- i: swapped orientation, finished, team1 of the shadow wins
DO $$ DECLARE c record; s record; BEGIN c := mk_case(9);
  SELECT * INTO s FROM shadow_forecasts WHERE id=c.sid;
  UPDATE matches SET team1_id=s.team2_id, team2_id=s.team1_id, status='finished', team1_score=0, team2_score=2 WHERE id=c.mid;
  PERFORM expect_sql('shadow:settle_swapped', format($q$UPDATE shadow_forecasts SET outcome='settled', winner_team_id=team1_id, team1_won=true, settle_reason='official_result' WHERE id=%L$q$, c.sid), true);
END $$;
-- j: team reassigned -> void ok, settle refused
DO $$ DECLARE c record; BEGIN c := mk_case(10);
  UPDATE matches SET team2_id='99999999-0000-0000-0000-000000000000', status='finished', team1_score=2, team2_score=0 WHERE id=c.mid;
  PERFORM expect_sql('shadow:settle_reassigned', format($q$UPDATE shadow_forecasts SET outcome='settled', winner_team_id=team1_id, team1_won=true, settle_reason='official_result' WHERE id=%L$q$, c.sid), false);
  PERFORM expect_sql('shadow:void_reassigned', format($q$UPDATE shadow_forecasts SET outcome='void', settle_reason='team_reassigned' WHERE id=%L$q$, c.sid), true);
  PERFORM expect_sql('shadow:resettle', format($q$UPDATE shadow_forecasts SET outcome='settled', winner_team_id=team1_id, team1_won=true, settle_reason='x' WHERE id=%L$q$, c.sid), false);
END $$;
-- k: finished but impossible score (no derived winner)
DO $$ DECLARE c record; BEGIN c := mk_case(11);
  UPDATE matches SET status='finished', team1_score=1, team2_score=0 WHERE id=c.mid;
  PERFORM expect_sql('shadow:settle_no_derived_winner', format($q$UPDATE shadow_forecasts SET outcome='settled', winner_team_id=team1_id, team1_won=true, settle_reason='official_result' WHERE id=%L$q$, c.sid), false);
END $$;

-- Predictions.
DO $$ DECLARE mid uuid; pid uuid; t1 uuid := '00000000-0000-0000-0000-00000000aaa1'; t2 uuid := '00000000-0000-0000-0000-00000000aaa2'; r record;
BEGIN
  INSERT INTO matches (team1_id, team2_id, scheduled_at, format, status) VALUES (t1, t2, date_trunc('second', now()) + interval '2 hours', 'BO3', 'upcoming') RETURNING id INTO mid;
  INSERT INTO predictions (match_id, model_version_id, created_at, is_pre_match, team1_win_prob, team2_win_prob, inputs_snapshot, actual_winner_team_id, brier)
    SELECT mid, 'elo', '2020-01-01', false, 0.7, 0.3, jsonb_build_object('team1Id', t1, 'team2Id', t2, 'fixtureScheduledAt', to_char(scheduled_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"+00:00"')), t1, 0.5
    FROM matches WHERE id = mid RETURNING id INTO pid;
  SELECT * INTO r FROM predictions WHERE id = pid;
  INSERT INTO test_log VALUES ('pred:insert_stamps_clock', true, true, r.created_at::text || ' pre=' || r.is_pre_match, r.created_at > now() - interval '1 minute' AND r.is_pre_match AND r.actual_winner_team_id IS NULL AND r.brier IS NULL);
  -- After kickoff insert: is_pre_match derived false.
  INSERT INTO matches (team1_id, team2_id, scheduled_at, format, status) VALUES (t1, t2, now() - interval '1 hour', 'BO3', 'live') RETURNING id INTO mid;
  INSERT INTO predictions (match_id, model_version_id, team1_win_prob, team2_win_prob, is_pre_match) VALUES (mid, 'elo', 0.5, 0.5, true) RETURNING id INTO pid;
  INSERT INTO test_log SELECT 'pred:insert_after_kickoff_not_pre', true, true, NULL, NOT is_pre_match FROM predictions WHERE id = pid;
END $$;
DO $$ DECLARE mid uuid; pid uuid; t1 uuid := '00000000-0000-0000-0000-00000000bbb1'; t2 uuid := '00000000-0000-0000-0000-00000000bbb2';
BEGIN
  INSERT INTO matches (team1_id, team2_id, scheduled_at, format, status) VALUES (t1, t2, date_trunc('second', now()) + interval '2 hours', 'BO3', 'upcoming') RETURNING id INTO mid;
  INSERT INTO predictions (match_id, model_version_id, team1_win_prob, team2_win_prob, inputs_snapshot)
    SELECT mid, 'elo', 0.7, 0.3, jsonb_build_object('team1Id', t1, 'team2Id', t2, 'fixtureScheduledAt', to_char(scheduled_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) FROM matches WHERE id = mid RETURNING id INTO pid;
  PERFORM expect_sql('pred:resolve_not_finished', format($q$UPDATE predictions SET actual_winner_team_id=%L, resolved_at=now(), brier=0.09, log_loss=0.35667494393873245 WHERE id=%L$q$, t1, pid), false);
  UPDATE matches SET status='finished', team1_score=2, team2_score=1 WHERE id = mid;
  PERFORM expect_sql('pred:resolve_wrong_winner', format($q$UPDATE predictions SET actual_winner_team_id=%L, resolved_at=now(), brier=0.49, log_loss=1.2039728043259361 WHERE id=%L$q$, t2, pid), false);
  PERFORM expect_sql('pred:resolve_bad_brier', format($q$UPDATE predictions SET actual_winner_team_id=%L, resolved_at=now(), brier=0.08, log_loss=0.35667494393873245 WHERE id=%L$q$, t1, pid), false);
  PERFORM expect_sql('pred:resolve_partial', format($q$UPDATE predictions SET actual_winner_team_id=%L WHERE id=%L$q$, t1, pid), false);
  PERFORM expect_sql('pred:resolve_official', format($q$UPDATE predictions SET actual_winner_team_id=%L, resolved_at='2000-01-01', brier=0.09000000000000002, log_loss=0.35667494393873245 WHERE id=%L$q$, t1, pid), true);
  INSERT INTO test_log SELECT 'pred:resolved_at_server_clock', true, true, resolved_at::text, resolved_at > now() - interval '1 minute' FROM predictions WHERE id = pid;
  PERFORM expect_sql('pred:rewrite_after_resolved', format($q$UPDATE predictions SET brier=0.1 WHERE id=%L$q$, pid), false);
END $$;
-- Kickoff moved 7h -> refused; swapped pair scored from the fixture's slot 1 (inverted) -> refused.
DO $$ DECLARE mid uuid; pid uuid; t1 uuid := '00000000-0000-0000-0000-00000000ccc1'; t2 uuid := '00000000-0000-0000-0000-00000000ccc2';
BEGIN
  INSERT INTO matches (team1_id, team2_id, scheduled_at, format, status) VALUES (t1, t2, date_trunc('second', now()) + interval '2 hours', 'BO3', 'upcoming') RETURNING id INTO mid;
  INSERT INTO predictions (match_id, model_version_id, team1_win_prob, team2_win_prob, inputs_snapshot)
    SELECT mid, 'elo', 0.7, 0.3, jsonb_build_object('team1Id', t1, 'team2Id', t2, 'fixtureScheduledAt', scheduled_at) FROM matches WHERE id = mid RETURNING id INTO pid;
  UPDATE matches SET status='finished', team1_score=2, team2_score=1, scheduled_at = scheduled_at + interval '7 hours' WHERE id = mid;
  PERFORM expect_sql('pred:resolve_kick_moved', format($q$UPDATE predictions SET actual_winner_team_id=%L, resolved_at=now(), brier=0.09, log_loss=0.35667494393873245 WHERE id=%L$q$, t1, pid), false);
  UPDATE matches SET scheduled_at = scheduled_at - interval '5 hours', team1_id = t2, team2_id = t1, team1_score = 1, team2_score = 2 WHERE id = mid;
  -- Until 0162 this case sent the snapshot-oriented score (0.09) and expected a refusal of the swapped pair itself.
  PERFORM expect_sql('pred:resolve_swapped_slot1_score', format($q$UPDATE predictions SET actual_winner_team_id=%L, resolved_at=now(), brier=0.49, log_loss=1.2039728043259361 WHERE id=%L$q$, t1, pid), false);
  UPDATE matches SET team1_id = t1, team2_id = t2, team1_score = 2, team2_score = 1 WHERE id = mid;
  PERFORM expect_sql('pred:resolve_drift_2h', format($q$UPDATE predictions SET actual_winner_team_id=%L, resolved_at=now(), brier=0.09, log_loss=0.35667494393873245 WHERE id=%L$q$, t1, pid), true);
  PERFORM expect_sql('pred:delete', format($q$DELETE FROM predictions WHERE id=%L$q$, pid), false);
END $$;
-- Migration 0162: the provider moved the SAME two teams to the other slots (team 1 <-> team 2).
-- The forecast resolves, scored from the SNAPSHOT's team 1 (p = 0.7 is its probability); a third team never.
DO $$ DECLARE mid uuid; pid uuid; r record;
  t1 uuid := '00000000-0000-0000-0000-00000000ddd1'; t2 uuid := '00000000-0000-0000-0000-00000000ddd2'; t3 uuid := '00000000-0000-0000-0000-00000000ddd3';
BEGIN
  -- (a) snapshot team 1 WINS from the fixture's slot 2; real start 45 min after the planned one.
  INSERT INTO matches (team1_id, team2_id, scheduled_at, format, status) VALUES (t1, t2, date_trunc('second', now()) + interval '2 hours', 'BO3', 'upcoming') RETURNING id INTO mid;
  INSERT INTO predictions (match_id, model_version_id, team1_win_prob, team2_win_prob, inputs_snapshot)
    SELECT mid, 'elo', 0.7, 0.3, jsonb_build_object('team1Id', t1, 'team2Id', t2, 'fixtureScheduledAt', scheduled_at) FROM matches WHERE id = mid RETURNING id INTO pid;
  UPDATE matches SET team1_id = t2, team2_id = t1, status='finished', team1_score=1, team2_score=2, scheduled_at = scheduled_at + interval '45 minutes' WHERE id = mid;
  PERFORM expect_sql('pred:swap_won_slot1_score_refused', format($q$UPDATE predictions SET actual_winner_team_id=%L, resolved_at=now(), brier=0.49, log_loss=1.2039728043259361 WHERE id=%L$q$, t1, pid), false);
  PERFORM expect_sql('pred:swap_won_wrong_winner', format($q$UPDATE predictions SET actual_winner_team_id=%L, resolved_at=now(), brier=0.49, log_loss=1.2039728043259361 WHERE id=%L$q$, t2, pid), false);
  PERFORM expect_sql('pred:swap_won_resolves', format($q$UPDATE predictions SET actual_winner_team_id=%L, resolved_at='2000-01-01', brier=0.09000000000000002, log_loss=0.35667494393873245 WHERE id=%L$q$, t1, pid), true);
  SELECT * INTO r FROM predictions WHERE id = pid;
  INSERT INTO test_log VALUES ('pred:swap_won_stored_numbers', true, true, r.brier::text || ' / ' || r.log_loss::text,
    coalesce(r.actual_winner_team_id = t1 AND abs(r.brier - 0.09) < 1e-9 AND abs(r.log_loss - 0.35667494393873245) < 1e-9 AND r.resolved_at > now() - interval '1 minute', false));
  -- A resolved row never changes, not even back to the slot-1 reading.
  PERFORM expect_sql('pred:swap_won_rewrite_after_resolved', format($q$UPDATE predictions SET actual_winner_team_id=%L, brier=0.49, log_loss=1.2039728043259361 WHERE id=%L$q$, t2, pid), false);
  INSERT INTO test_log SELECT 'pred:swap_won_resolved_row_unchanged', true, true, x.brier::text,
    coalesce(x.actual_winner_team_id = r.actual_winner_team_id AND x.brier = r.brier AND x.log_loss = r.log_loss AND x.resolved_at = r.resolved_at, false)
    FROM predictions x WHERE x.id = pid;

  -- (b) snapshot team 1 LOSES: the fixture's slot 1 (the snapshot's team 2) wins 2-0.
  INSERT INTO matches (team1_id, team2_id, scheduled_at, format, status) VALUES (t1, t2, date_trunc('second', now()) + interval '2 hours', 'BO3', 'upcoming') RETURNING id INTO mid;
  INSERT INTO predictions (match_id, model_version_id, team1_win_prob, team2_win_prob, inputs_snapshot)
    SELECT mid, 'elo', 0.7, 0.3, jsonb_build_object('team1Id', t1, 'team2Id', t2, 'fixtureScheduledAt', scheduled_at) FROM matches WHERE id = mid RETURNING id INTO pid;
  UPDATE matches SET team1_id = t2, team2_id = t1, status='finished', team1_score=2, team2_score=0 WHERE id = mid;
  PERFORM expect_sql('pred:swap_lost_slot1_score_refused', format($q$UPDATE predictions SET actual_winner_team_id=%L, resolved_at=now(), brier=0.09, log_loss=0.35667494393873245 WHERE id=%L$q$, t2, pid), false);
  PERFORM expect_sql('pred:swap_lost_resolves', format($q$UPDATE predictions SET actual_winner_team_id=%L, resolved_at=now(), brier=0.49, log_loss=1.2039728043259361 WHERE id=%L$q$, t2, pid), true);
  INSERT INTO test_log SELECT 'pred:swap_lost_stored_numbers', true, true, x.brier::text || ' / ' || x.log_loss::text,
    coalesce(x.actual_winner_team_id = t2 AND abs(x.brier - 0.49) < 1e-9 AND abs(x.log_loss - 1.2039728043259361) < 1e-9, false)
    FROM predictions x WHERE x.id = pid;

  -- (c) a team REALLY replaced (one of the pair + a third team) is refused in either slot order.
  INSERT INTO matches (team1_id, team2_id, scheduled_at, format, status) VALUES (t1, t2, date_trunc('second', now()) + interval '2 hours', 'BO3', 'upcoming') RETURNING id INTO mid;
  INSERT INTO predictions (match_id, model_version_id, team1_win_prob, team2_win_prob, inputs_snapshot)
    SELECT mid, 'elo', 0.7, 0.3, jsonb_build_object('team1Id', t1, 'team2Id', t2, 'fixtureScheduledAt', scheduled_at) FROM matches WHERE id = mid RETURNING id INTO pid;
  UPDATE matches SET team1_id = t3, team2_id = t1, status='finished', team1_score=0, team2_score=2 WHERE id = mid;
  PERFORM expect_sql('pred:reassigned_third_team_other_slot', format($q$UPDATE predictions SET actual_winner_team_id=%L, resolved_at=now(), brier=0.09, log_loss=0.35667494393873245 WHERE id=%L$q$, t1, pid), false);
  UPDATE matches SET team1_id = t1, team2_id = t3, team1_score=2, team2_score=0 WHERE id = mid;
  PERFORM expect_sql('pred:reassigned_third_team_same_slot', format($q$UPDATE predictions SET actual_winner_team_id=%L, resolved_at=now(), brier=0.09, log_loss=0.35667494393873245 WHERE id=%L$q$, t1, pid), false);
  -- (d) the other rules are untouched: swapped pair with the kickoff moved 7h stays refused,
  --     and resolves once the same fixture is back inside the accepted drift.
  UPDATE matches SET team1_id = t2, team2_id = t1, team1_score=0, team2_score=2, scheduled_at = scheduled_at + interval '7 hours' WHERE id = mid;
  PERFORM expect_sql('pred:swap_kick_moved_7h', format($q$UPDATE predictions SET actual_winner_team_id=%L, resolved_at=now(), brier=0.09, log_loss=0.35667494393873245 WHERE id=%L$q$, t1, pid), false);
  UPDATE matches SET scheduled_at = scheduled_at - interval '2 hours' WHERE id = mid;
  PERFORM expect_sql('pred:swap_drift_5h_resolves', format($q$UPDATE predictions SET actual_winner_team_id=%L, resolved_at=now(), brier=0.09, log_loss=0.35667494393873245 WHERE id=%L$q$, t1, pid), true);
END $$;

-- Migration 0173: the market reference shadow is also recorded on a `postponed` fixture with a
-- known time; every other model version, and every other INSERT rule, is as before.
DO $$ DECLARE mid uuid; t1 uuid := '00000000-0000-0000-0000-000000007301'; t2 uuid := '00000000-0000-0000-0000-000000007302';
  ins text := $q$INSERT INTO shadow_forecasts (match_id, model_version, model_role, team1_id, team2_id, format, scheduled_at, data_cutoff_at, team1_prob, feature_hash)
    SELECT id, %L, 'challenger', team1_id, team2_id, 'BO3', scheduled_at, now() - interval '5 minutes', 0.6, %L FROM matches WHERE id = %L$q$;
BEGIN
  INSERT INTO matches (team1_id, team2_id, scheduled_at, format, status) VALUES (t1, t2, date_trunc('second', now()) + interval '2 hours', 'BO3', 'postponed') RETURNING id INTO mid;
  PERFORM expect_sql('shadow:postponed_other_model_refused', format(ins, 'elo-series-v1/k24', 'h1', mid), false);
  PERFORM expect_sql('shadow:postponed_v6_refused', format(ins, 'v6-tier-fast-2026-11-04/k16-t50-b1.5-dur', 'h2', mid), false);
  PERFORM expect_sql('shadow:postponed_lookalike_refused', format(ins, 'x-market-correction-v1/beta0', 'h3', mid), false);
  PERFORM expect_sql('shadow:postponed_market_reference_ok', format(ins, 'market-correction-v1/beta0', 'h4', mid), true);
  -- The other INSERT rules still hold for the market reference.
  UPDATE matches SET status = 'cancelled' WHERE id = mid;
  PERFORM expect_sql('shadow:cancelled_market_reference_refused', format(ins, 'market-correction-v2/beta0', 'h5', mid), false);
  UPDATE matches SET status = 'live' WHERE id = mid;
  PERFORM expect_sql('shadow:live_market_reference_refused', format(ins, 'market-correction-v2/beta0', 'h6', mid), false);
  UPDATE matches SET status = 'postponed', scheduled_at = now() - interval '1 minute' WHERE id = mid;
  PERFORM expect_sql('shadow:postponed_market_reference_after_kickoff_refused', format(ins, 'market-correction-v2/beta0', 'h7', mid), false);
  UPDATE matches SET scheduled_at = NULL WHERE id = mid;
  PERFORM expect_sql('shadow:postponed_market_reference_without_time_refused', format(ins, 'market-correction-v2/beta0', 'h8', mid), false);
  -- `upcoming` is unchanged for both kinds.
  INSERT INTO matches (team1_id, team2_id, scheduled_at, format, status) VALUES (t1, t2, date_trunc('second', now()) + interval '3 hours', 'BO3', 'upcoming') RETURNING id INTO mid;
  PERFORM expect_sql('shadow:upcoming_other_model_ok', format(ins, 'elo-series-v1/k24', 'h9', mid), true);
  PERFORM expect_sql('shadow:upcoming_market_reference_ok', format(ins, 'market-correction-v1/beta0', 'h10', mid), true);
END $$;
-- audit A2: race between the server's SELECT of the match and the INSERT. The server built the row
-- for slots (t1,t2); a full sync swapped the slots before the INSERT -> the trigger refuses it.
DO $$ DECLARE mid uuid; t1 uuid := '00000000-0000-0000-0000-a2a2a2a2a2a1'; t2 uuid := '00000000-0000-0000-0000-a2a2a2a2a2a2'; BEGIN
  INSERT INTO matches (team1_id, team2_id, scheduled_at, format, status) VALUES (t1, t2, date_trunc('second', now()) + interval '3 hours', 'BO3', 'upcoming') RETURNING id INTO mid;
  UPDATE matches SET team1_id = t2, team2_id = t1 WHERE id = mid;
  PERFORM expect_sql('shadow:a2_insert_after_slot_swap', format($q$INSERT INTO shadow_forecasts (match_id, model_version, model_role, team1_id, team2_id, format, scheduled_at, data_cutoff_at, team1_prob, feature_hash)
    SELECT %L, 'a2', 'challenger', %L, %L, 'BO3', scheduled_at, now() - interval '1 day', 0.8, 'h' FROM matches WHERE id = %L$q$, mid, t1, t2, mid), false);
  PERFORM expect_sql('shadow:a2_insert_oriented_to_current', format($q$INSERT INTO shadow_forecasts (match_id, model_version, model_role, team1_id, team2_id, format, scheduled_at, data_cutoff_at, team1_prob, feature_hash)
    SELECT %L, 'a2', 'challenger', %L, %L, 'BO3', scheduled_at, now() - interval '1 day', 0.2, 'h' FROM matches WHERE id = %L$q$, mid, t2, t1, mid), true);
  UPDATE matches SET format = 'BO1' WHERE id = mid;
  PERFORM expect_sql('shadow:a2_insert_after_format_change', format($q$INSERT INTO shadow_forecasts (match_id, model_version, model_role, team1_id, team2_id, format, scheduled_at, data_cutoff_at, team1_prob, feature_hash)
    SELECT %L, 'a2b', 'challenger', %L, %L, 'BO3', scheduled_at, now() - interval '1 day', 0.2, 'h' FROM matches WHERE id = %L$q$, mid, t2, t1, mid), false);
END $$;

-- Migration 0177 (audit F07/Z0): a CONFIRMED reschedule (postponed, known time, rechecked by id within
-- 30 minutes) is forecastable by every model; a stale recheck or an unannounced delay is still refused.
DO $$ DECLARE mid uuid; t1 uuid := '00000000-0000-0000-0000-000000017701'; t2 uuid := '00000000-0000-0000-0000-000000017702';
  ins text := $q$INSERT INTO shadow_forecasts (match_id, model_version, model_role, team1_id, team2_id, format, scheduled_at, data_cutoff_at, team1_prob, feature_hash)
    SELECT id, %L, 'challenger', team1_id, team2_id, 'BO3', scheduled_at, now() - interval '5 minutes', 0.6, %L FROM matches WHERE id = %L$q$;
BEGIN
  INSERT INTO matches (team1_id, team2_id, scheduled_at, format, status, fetched_at) VALUES (t1, t2, date_trunc('second', now()) + interval '5 hours', 'BO3', 'postponed', now() - interval '3 minutes') RETURNING id INTO mid;
  PERFORM expect_sql('shadow:0177_confirmed_reschedule_champion_ok', format(ins, 'elo-series-v1/k24', 'r1', mid), true);
  PERFORM expect_sql('shadow:0177_confirmed_reschedule_ensemble_ok', format(ins, 'ensemble-v1/elo-glicko-ctx', 'r2', mid), true);
  UPDATE matches SET fetched_at = now() - interval '45 minutes' WHERE id = mid;
  PERFORM expect_sql('shadow:0177_stale_recheck_refused', format(ins, 'v6-tier-fast-2026-11-04/k16-t50-b1.5-dur', 'r3', mid), false);
  PERFORM expect_sql('shadow:0177_stale_recheck_market_reference_ok', format(ins, 'market-correction-v1/beta0', 'r4', mid), true);
  UPDATE matches SET fetched_at = now() + interval '10 minutes' WHERE id = mid;
  PERFORM expect_sql('shadow:0177_future_recheck_refused', format(ins, 'glicko-v1/c12-rd350', 'r5', mid), false);
  UPDATE matches SET fetched_at = now(), scheduled_at = NULL WHERE id = mid;
  PERFORM expect_sql('shadow:0177_unannounced_delay_refused', format(ins, 'lgbm-20261114-aaaa1111', 'r6', mid), false);
  UPDATE matches SET scheduled_at = now() - interval '1 minute' WHERE id = mid;
  PERFORM expect_sql('shadow:0177_confirmed_after_kickoff_refused', format(ins, 'lgbm-20261114-aaaa1111', 'r7', mid), false);
END $$;
