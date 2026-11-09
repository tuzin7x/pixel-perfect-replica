-- Gestor de Banca: behaviour test of guard_bank_bet() (latest definition: migration 0130) and of the
-- 0130 other-side paper guard. One case per attempted violation, labelled
--   'bank:<expected error>:<variant>'  -> expect_err: must fail WITH THAT error (message or constraint name);
--   'bank:ok:<variant>'                -> expect_sql(..., true): must be accepted.
-- src/lib/db-guards/bank-guard-coverage.test.ts fails when a RAISE of guard_bank_bet has fewer labelled
-- cases here than RAISE sites with that error.
-- Paper entries are FIXTURES: inserted with value_bets_paper_guard (0111) disabled for that one insert so
-- any shape can be built (the real writer is covered by gen-paper.ts); the 0130 other-side guard stays on.
-- Bets are written as service_role, like bankrolls.server.ts.

CREATE OR REPLACE FUNCTION expect_err(label text, stmt text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE e text; st text; want text := split_part(label, ':', 2);
BEGIN
  BEGIN
    EXECUTE stmt;
    INSERT INTO test_log VALUES (label, false, true, 'accepted (wanted ' || want || ')', false);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS e = MESSAGE_TEXT, st = RETURNED_SQLSTATE;
    INSERT INTO test_log VALUES (label, false, false, st || ' ' || e, e = want OR position('"' || want || '"' IN e) > 0);
  END;
END $$;

-- DELETE as the table owner: since 0140 service_role has no DELETE privilege on bank_bets (first
-- barrier, tested below as "grant:"), so the trigger rule (second barrier) is exercised as the owner.
CREATE OR REPLACE FUNCTION fx_delete_bet(b text, pname text) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$
  DELETE FROM bank_bets WHERE bank = b AND paper_bet_id = md5('p:' || pname)::uuid
$$;
CREATE OR REPLACE FUNCTION expect_denied(label text, stmt text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE e text; st text;
BEGIN
  BEGIN
    EXECUTE stmt;
    INSERT INTO test_log VALUES (label, false, true, 'accepted (wanted 42501)', false);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS e = MESSAGE_TEXT, st = RETURNED_SQLSTATE;
    INSERT INTO test_log VALUES (label, false, false, st || ' ' || e, st = '42501');
  END;
END $$;

-- Deterministic ids: match md5('m:'||name), paper md5('p:'||name); picked team = team-a.
CREATE OR REPLACE FUNCTION fx_match(mname text, kick timestamptz, st text DEFAULT 'upcoming') RETURNS void
LANGUAGE sql SECURITY DEFINER AS $$
  INSERT INTO matches (id, team1_id, team2_id, scheduled_at, format, status)
  VALUES (md5('m:' || mname)::uuid, md5('team-a')::uuid, md5('team-b')::uuid, kick, 'BO3', st)
$$;
CREATE OR REPLACE FUNCTION fx_paper(pname text, mname text, ask numeric DEFAULT 0.5, bid numeric DEFAULT 0.49, depth numeric DEFAULT 100,
  src text DEFAULT 'live_book', age interval DEFAULT '1 minute', pol text DEFAULT 'first_sight', wb boolean DEFAULT true,
  oask numeric DEFAULT NULL, obid numeric DEFAULT NULL, fair numeric DEFAULT NULL, mirror boolean DEFAULT true) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE mp numeric := (ask + bid) / 2;
BEGIN
  -- Since 0141 a paper entry with a market fair must carry the other side of the same book: by
  -- default the fixture uses the mirrored binary book (other ask = 1 - bid, other bid = 1 - ask).
  -- mirror => false leaves the other side out, and then the fair too unless it is given explicitly.
  IF mirror AND oask IS NULL AND obid IS NULL THEN
    oask := 1 - bid; obid := 1 - ask;
  END IF;
  IF fair IS NULL AND oask IS NOT NULL AND obid IS NOT NULL THEN
    fair := mp / (mp + (oask + obid) / 2);
  END IF;
  ALTER TABLE value_bets_paper DISABLE TRIGGER value_bets_paper_guard;
  INSERT INTO value_bets_paper (id, opinion_id, match_id, picked_team_id, basis, model_p, market_id, entry_ask, entry_bid, entry_observed_at,
    entry_source, edge, kelly_stake, would_bet, entry_ask_size, market_fair, entry_policy, entry_opp_ask, entry_opp_bid)
  VALUES (md5('p:' || pname)::uuid, md5('o:' || pname)::uuid, md5('m:' || mname)::uuid, md5('team-a')::uuid, 'model', 0.6, 'mkt',
    ask, bid, now() - age, src, 0.1, CASE WHEN wb THEN 0.02 ELSE 0 END, wb, depth, fair, pol, oask, obid);
  ALTER TABLE value_bets_paper ENABLE TRIGGER value_bets_paper_guard;
END $$;
CREATE OR REPLACE FUNCTION fx_paper_outcome(pname text, res text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  ALTER TABLE value_bets_paper DISABLE TRIGGER value_bets_paper_guard;
  UPDATE value_bets_paper SET outcome = res WHERE id = md5('p:' || pname)::uuid;
  ALTER TABLE value_bets_paper ENABLE TRIGGER value_bets_paper_guard;
END $$;
-- Settled history row written with the bank guard off (fixture for the v3 stop rule).
CREATE OR REPLACE FUNCTION fx_settled_bet(bank text, pname text, stake numeric, pnl numeric) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  ALTER TABLE bank_bets DISABLE TRIGGER bank_bets_guard;
  INSERT INTO bank_bets (bank, paper_bet_id, match_id, picked_team_id, entry_ask, stake, available_before, recorded_at, outcome, pnl, settled_at)
  SELECT bank, id, match_id, picked_team_id, entry_ask, stake, 0, now(), CASE WHEN pnl < 0 THEN 'lost' ELSE 'won' END, pnl, clock_timestamp()
    FROM value_bets_paper WHERE id = md5('p:' || pname)::uuid;
  ALTER TABLE bank_bets ENABLE TRIGGER bank_bets_guard;
END $$;
-- The INSERT a bank writer would send; ask / match / team default to the paper entry's.
CREATE OR REPLACE FUNCTION bet(bank text, pname text, stake numeric, ask numeric DEFAULT NULL, mname text DEFAULT NULL, team uuid DEFAULT NULL,
  p_used numeric DEFAULT NULL, market_p numeric DEFAULT NULL, beta text DEFAULT NULL, res text DEFAULT NULL, pnl numeric DEFAULT NULL) RETURNS text
LANGUAGE sql AS $$
  SELECT format('INSERT INTO bank_bets (bank, paper_bet_id, match_id, picked_team_id, entry_ask, stake, p_used, market_p, beta_version, outcome, pnl) '
    || 'VALUES (%L, %L, %L, %L, %L, %L, %L, %L, %L, %L, %L)',
    bank, md5('p:' || pname)::uuid,
    COALESCE(md5('m:' || mname)::uuid, (SELECT match_id FROM value_bets_paper WHERE id = md5('p:' || pname)::uuid)),
    COALESCE(team, md5('team-a')::uuid),
    COALESCE(ask, (SELECT entry_ask FROM value_bets_paper WHERE id = md5('p:' || pname)::uuid)),
    stake, p_used, market_p, beta, res, pnl)
$$;
CREATE OR REPLACE FUNCTION upd(bank text, pname text, sets text) RETURNS text LANGUAGE sql AS $$
  SELECT format('UPDATE bank_bets SET %s WHERE bank = %L AND paper_bet_id = %L', sets, bank, md5('p:' || pname)::uuid)
$$;

SELECT fx_match('main', date_trunc('second', now()) + interval '2 hours');
SELECT fx_match('past', now() - interval '1 minute', 'live');
SELECT fx_match('nokick', NULL);
-- Same UTC kickoff day as 'main' (v3 is one bet per fixture, so its daily cap needs several fixtures).
SELECT fx_match(n, (SELECT scheduled_at FROM matches WHERE id = md5('m:main')::uuid)) FROM unnest(ARRAY['v3a','v3b','v3c','v3d']) n;
SELECT fx_match('day2', (SELECT scheduled_at FROM matches WHERE id = md5('m:main')::uuid) + interval '1 day');
SELECT fx_match('day3', (SELECT scheduled_at FROM matches WHERE id = md5('m:main')::uuid) + interval '2 days');
SELECT fx_match('day4', (SELECT scheduled_at FROM matches WHERE id = md5('m:main')::uuid) + interval '3 days');
SELECT fx_match('day5', (SELECT scheduled_at FROM matches WHERE id = md5('m:main')::uuid) + interval '4 days');

-- ---------- 0130 other-side paper guard (value_bets_paper_opp_guard) ----------
SELECT expect_sql('bank:ok:paper_other_side_same_book', $$SELECT fx_paper('opp_ok', 'main', oask => 0.51, obid => 0.50)$$, true);
SELECT expect_sql('bank:ok:paper_without_other_side_nor_fair', $$SELECT fx_paper('opp_none', 'main', mirror => false)$$, true);
SELECT expect_err('paper:value_bet_paper_missing_opp_side:fair_without_other_side', $$SELECT fx_paper('opp_fair_only', 'main', mirror => false, fair => 0.495)$$);
SELECT expect_err('paper:value_bet_paper_bad_opp_side:half_other_side', $$SELECT fx_paper('opp_half', 'main', oask => 0.51)$$);
SELECT expect_err('paper:value_bet_paper_bad_opp_side:other_bid_above_ask', $$SELECT fx_paper('opp_crossed', 'main', oask => 0.50, obid => 0.51)$$);
SELECT expect_err('paper:value_bet_paper_opp_not_same_book:fair_0.6', $$SELECT fx_paper('opp_fair', 'main', oask => 0.51, obid => 0.50, fair => 0.6)$$);

SET ROLE service_role;
SELECT expect_err('paper:value_bet_paper_entry_frozen:other_side', $$UPDATE value_bets_paper SET entry_opp_ask = 0.52 WHERE id = md5('p:opp_ok')::uuid$$);

-- ---------- rules shared by every bank (agressiva-v2 as the vehicle) ----------
SELECT fx_paper('a_ok', 'main');
SELECT expect_err('bank:bank_bet_bank_archived:agressiva-v1', bet('agressiva-v1', 'a_ok', 10));
SELECT expect_err('bank:bank_bet_bank_archived:controlada-v1', bet('controlada-v1', 'a_ok', 1));
SELECT fx_paper('a_past', 'past');
SELECT expect_err('bank:bank_bet_after_kickoff:started', bet('agressiva-v2', 'a_past', 10));
SELECT fx_paper('a_nokick', 'nokick');
SELECT expect_err('bank:bank_bet_after_kickoff:no_kickoff', bet('agressiva-v2', 'a_nokick', 10));
SELECT expect_err('bank:bank_bet_not_a_paper_entry:price_differs', bet('agressiva-v2', 'a_ok', 10, ask => 0.45));
SELECT expect_err('bank:bank_bet_not_a_paper_entry:other_match', bet('agressiva-v2', 'a_ok', 10, mname => 'v3a'));
SELECT expect_err('bank:bank_bet_not_a_paper_entry:other_team', bet('agressiva-v2', 'a_ok', 10, team => md5('team-b')::uuid));
SELECT expect_err('bank:bank_bet_not_a_paper_entry:no_paper', bet('agressiva-v2', 'missing', 10, ask => 0.5, mname => 'main'));
SELECT fx_paper('a_late', 'main', pol => 'late_window');
SELECT expect_err('bank:bank_bet_not_first_sight:late_window', bet('agressiva-v2', 'a_late', 10));
SELECT fx_paper('a_odd143', 'main', ask => 0.70, bid => 0.69);
SELECT expect_err('bank:bank_bet_odds_below_minimum:odd_1.43', bet('agressiva-v2', 'a_odd143', 10));
SELECT fx_paper('a_odd149', 'main', ask => 0.67, bid => 0.66);
SELECT expect_err('bank:bank_bet_odds_below_minimum:odd_1.49', bet('agressiva-v2', 'a_odd149', 10));
SELECT fx_paper('a_old', 'main', age => '31 minutes');
SELECT expect_err('bank:bank_bet_stale_entry:book_31_min', bet('agressiva-v2', 'a_old', 10));
SELECT fx_paper('a_tick', 'main', src => 'odds_tick');
SELECT expect_err('bank:bank_bet_stale_entry:source_odds_tick', bet('agressiva-v2', 'a_tick', 10));
SELECT fx_paper('a_quote', 'main', src => 'pick_quote');
SELECT expect_err('bank:bank_bet_stale_entry:source_pick_quote', bet('agressiva-v2', 'a_quote', 10));
SELECT fx_paper('a_nosize', 'main', depth => NULL);
SELECT expect_err('bank:bank_bet_stale_entry:unknown_size', bet('agressiva-v2', 'a_nosize', 10));
SELECT fx_paper('a_shallow', 'main', depth => 15);
SELECT expect_err('bank:bank_bet_over_depth:size_15_x_ask_0.5_lt_10', bet('agressiva-v2', 'a_shallow', 10));
SELECT expect_err('bank:bank_bet_over_depth:null_stake', bet('agressiva-v2', 'a_ok', NULL));
SELECT expect_err('bank:bank_bet_probability_not_used:agressiva-v2', bet('agressiva-v2', 'a_ok', 10, p_used => 0.5, market_p => 0.5, beta => 'beta0'));
SELECT fx_paper('u_bank', 'main');
SELECT expect_err('bank:bank_bets_bank_check:unknown_bank', bet('controlada-v9', 'u_bank', 1));

-- ---------- agressiva-v2 (US$ 10 minimum, 50% exposure) ----------
SELECT expect_err('bank:bank_bet_below_minimum_stake:agressiva_9.99', bet('agressiva-v2', 'a_ok', 9.99));
SELECT fx_paper('a_deep', 'main', depth => 200);
SELECT expect_err('bank:bank_bet_over_available_balance:stake_50.02_of_50', bet('agressiva-v2', 'a_deep', 50.02));
SELECT expect_sql('bank:ok:agressiva_20_in_play', bet('agressiva-v2', 'a_ok', 20), true);
INSERT INTO test_log SELECT 'bank:ok:trigger_stamps_available_before_and_clock', true, true, NULL,
  available_before = 50 AND recorded_at > now() - interval '1 minute'
  FROM bank_bets WHERE bank = 'agressiva-v2' AND paper_bet_id = md5('p:a_ok')::uuid;
SELECT expect_err('bank:bank_bet_over_available_balance:in_play_counts_30.01_of_30', bet('agressiva-v2', 'a_deep', 30.01));
SELECT fx_paper('a_exp', 'main');
SELECT expect_err('bank:bank_bet_exposure:20_plus_10_gt_25', bet('agressiva-v2', 'a_exp', 10));

-- Settlement and immutability of the open 20 (paper still pending).
SELECT expect_err('bank:bank_bet_partial_result:pnl_without_outcome', upd('agressiva-v2', 'a_ok', 'pnl = -20'));
SELECT expect_err('bank:bank_bet_partial_result:settled_at_without_outcome', upd('agressiva-v2', 'a_ok', 'settled_at = now()'));
SELECT expect_err('bank:bank_bet_entry_frozen:stake', upd('agressiva-v2', 'a_ok', 'stake = 1'));
SELECT expect_err('bank:bank_bet_entry_frozen:entry_ask', upd('agressiva-v2', 'a_ok', 'entry_ask = 0.4'));
SELECT expect_err('bank:bank_bet_entry_frozen:available_before', upd('agressiva-v2', 'a_ok', 'available_before = 999'));
SELECT expect_err('bank:bank_bet_entry_frozen:recorded_at', upd('agressiva-v2', 'a_ok', $$recorded_at = now() - interval '1 day'$$));
SELECT expect_err('bank:bank_bet_outcome_mismatch:paper_still_pending', upd('agressiva-v2', 'a_ok', $$outcome = 'won', pnl = 20$$));
SELECT fx_paper_outcome('a_ok', 'lost');
SELECT expect_err('bank:bank_bet_outcome_mismatch:won_but_paper_lost', upd('agressiva-v2', 'a_ok', $$outcome = 'won', pnl = 20$$));
SELECT expect_err('bank:bank_bet_outcome_mismatch:void_but_paper_lost', upd('agressiva-v2', 'a_ok', $$outcome = 'void', pnl = 0$$));
SELECT expect_err('bank:bank_bet_bad_pnl:lost_minus_19', upd('agressiva-v2', 'a_ok', $$outcome = 'lost', pnl = -19$$));
SELECT expect_err('bank:bank_bet_bad_pnl:lost_null_pnl', upd('agressiva-v2', 'a_ok', $$outcome = 'lost', pnl = NULL$$));
SELECT expect_sql('bank:ok:agressiva_settle_lost_minus_stake', upd('agressiva-v2', 'a_ok', $$outcome = 'lost', pnl = -20$$), true);
SELECT expect_err('bank:bank_bet_outcome_once:lost_to_void', upd('agressiva-v2', 'a_ok', $$outcome = 'void', pnl = 0$$));
SELECT expect_err('bank:bank_bet_outcome_once:pnl_change', upd('agressiva-v2', 'a_ok', 'pnl = -19.99'));
SELECT expect_err('bank:bank_bet_outcome_once:settled_at_change', upd('agressiva-v2', 'a_ok', $$settled_at = now() - interval '1 day'$$));
SELECT expect_err('bank:bank_bet_immutable:delete_settled', $$SELECT fx_delete_bet('agressiva-v2', 'a_ok')$$);
SELECT expect_denied('grant:service_role_no_delete:delete_settled', $$DELETE FROM bank_bets WHERE bank = 'agressiva-v2' AND paper_bet_id = md5('p:a_ok')::uuid$$);
-- Balance is now 30, nothing in play.
SELECT fx_paper('a_fill', 'main');
SELECT expect_err('bank:bank_bet_fill_later:outcome_and_pnl_at_insert', bet('agressiva-v2', 'a_fill', 10, res => 'won', pnl => 10));
SELECT expect_err('bank:bank_bet_fill_later:pnl_at_insert', bet('agressiva-v2', 'a_fill', 10, pnl => 10));
SELECT fx_paper('a_win', 'main');
SELECT expect_sql('bank:ok:agressiva_10_after_loss', bet('agressiva-v2', 'a_win', 10), true);
SELECT expect_err('bank:bank_bet_immutable:delete_open', $$SELECT fx_delete_bet('agressiva-v2', 'a_win')$$);
SELECT expect_denied('grant:service_role_no_delete:delete_open', $$DELETE FROM bank_bets WHERE bank = 'agressiva-v2' AND paper_bet_id = md5('p:a_win')::uuid$$);
SELECT fx_paper_outcome('a_win', 'won');
SELECT expect_err('bank:bank_bet_bad_pnl:v2_net_of_fee_refused', upd('agressiva-v2', 'a_win', $$outcome = 'won', pnl = 9.51$$));
SELECT expect_sql('bank:ok:v2_gross_pnl_accepted', upd('agressiva-v2', 'a_win', $$outcome = 'won', pnl = 10$$), true);

-- ---------- controlada-v2 (would_bet, 2% of available, 6% per UTC kickoff day) ----------
SELECT fx_paper('c2_nowb', 'main', wb => false);
SELECT expect_err('bank:bank_bet_no_value:would_bet_false', bet('controlada-v2', 'c2_nowb', 1));
SELECT fx_paper('c2_big', 'main');
SELECT expect_err('bank:bank_bet_probability_not_used:controlada-v2', bet('controlada-v2', 'c2_big', 1, p_used => 0.5, market_p => 0.5, beta => 'beta0'));
SELECT expect_err('bank:bank_bet_over_kelly_cap:v2_1.5_gt_2pct_of_50', bet('controlada-v2', 'c2_big', 1.5));
SELECT fx_paper(n, 'main') FROM unnest(ARRAY['c2_1','c2_2','c2_3','c2_4']) n;
SELECT expect_sql('bank:ok:controlada_v2_1.00', bet('controlada-v2', 'c2_1', 1), true);
SELECT expect_sql('bank:ok:controlada_v2_0.98', bet('controlada-v2', 'c2_2', 0.98), true);
SELECT expect_sql('bank:ok:controlada_v2_0.96', bet('controlada-v2', 'c2_3', 0.96), true);
SELECT expect_err('bank:bank_bet_daily_cap:v2_2.94_plus_0.94_gt_3', bet('controlada-v2', 'c2_4', 0.94));
SELECT fx_paper('c2_day2', 'day2');
SELECT expect_sql('bank:ok:controlada_v2_other_kickoff_day', bet('controlada-v2', 'c2_day2', 0.94), true);

-- ---------- controlada-v3 (market price, beta0, net edge, 1/4 Kelly, one per fixture, 6%/day, stop 20%) ----------
-- Honest book: ask 0,50 / bid 0,49, other side 0,51 / 0,50 -> m = 0,495.
SELECT fx_paper('v3_honest', 'main', oask => 0.51, obid => 0.50);
SELECT expect_err('bank:bank_bet_below_minimum_stake:v3_0.40', bet('controlada-v3', 'v3_honest', 0.4, p_used => 0.495, market_p => 0.495, beta => 'beta0'));
SELECT fx_paper('v3_legacy', 'main', mirror => false);
SELECT expect_err('bank:bank_bet_market_book:no_other_side', bet('controlada-v3', 'v3_legacy', 0.5, p_used => 0.495, market_p => 0.495, beta => 'beta0'));
SELECT fx_paper('v3_wide', 'main', bid => 0.44, oask => 0.54, obid => 0.53);
SELECT expect_err('bank:bank_bet_market_book:own_spread_0.06', bet('controlada-v3', 'v3_wide', 0.5, p_used => 0.47 / (0.47 + 0.535), market_p => 0.47 / (0.47 + 0.535), beta => 'beta0'));
SELECT fx_paper('v3_owide', 'main', oask => 0.56, obid => 0.50);
SELECT expect_err('bank:bank_bet_market_book:other_spread_0.06', bet('controlada-v3', 'v3_owide', 0.5, p_used => 0.495 / (0.495 + 0.53), market_p => 0.495 / (0.495 + 0.53), beta => 'beta0'));
SELECT fx_paper('v3_sum', 'main', oask => 0.45, obid => 0.44);
SELECT expect_err('bank:bank_bet_market_book:sum_of_mids_0.94', bet('controlada-v3', 'v3_sum', 0.5, p_used => 0.495 / 0.94, market_p => 0.495 / 0.94, beta => 'beta0'));
SELECT expect_err('bank:bank_bet_bad_probability:p_used_not_m', bet('controlada-v3', 'v3_honest', 0.5, p_used => 0.6, market_p => 0.495, beta => 'beta0'));
SELECT expect_err('bank:bank_bet_bad_probability:market_p_not_m', bet('controlada-v3', 'v3_honest', 0.5, p_used => 0.495, market_p => 0.5, beta => 'beta0'));
SELECT expect_err('bank:bank_bet_bad_probability:other_beta_version', bet('controlada-v3', 'v3_honest', 0.5, p_used => 0.495, market_p => 0.495, beta => 'beta1'));
SELECT expect_err('bank:bank_bet_bad_probability:missing_p_used', bet('controlada-v3', 'v3_honest', 0.5, market_p => 0.495, beta => 'beta0'));
SELECT expect_err('bank:bank_bet_no_net_value:beta0_honest_book', bet('controlada-v3', 'v3_honest', 0.5, p_used => 0.495, market_p => 0.495, beta => 'beta0'));
-- With beta0 (p = m) and an honest book, m <= ask / (sum of mids) <= ask / 0,98 < 1,03 x (ask + fee), so
-- no_net_value always fires first and the Kelly / one-per-fixture / daily-cap checks below are unreachable.
-- They are reached with a SYNTHETIC crossed book (bid 0,60 > ask 0,50, other side 0,46 / 0,44 -> m = 0,55,
-- net edge 7,3%, 1/4 Kelly 1,923%), which the real paper guard (0111) would never accept.
SELECT fx_paper(n, m, ask => 0.5, bid => 0.6, oask => 0.46, obid => 0.44)
  FROM (VALUES ('v3x_a1','v3a'), ('v3x_a2','v3a'), ('v3x_b','v3b'), ('v3x_c','v3c'), ('v3x_d','v3d'), ('v3x_day2','day2'),
               ('v3x_hist1','day4'), ('v3x_hist2','day4'), ('v3x_day3','day3'), ('v3x_stop','day4'), ('v3x_fill','day5')) t(n, m);
SELECT expect_err('bank:bank_bet_over_kelly_cap:v3_1.00_gt_quarter_kelly_0.96', bet('controlada-v3', 'v3x_a1', 1.0, p_used => 0.55, market_p => 0.55, beta => 'beta0'));
SELECT expect_sql('bank:ok:controlada_v3_0.96_quarter_kelly', bet('controlada-v3', 'v3x_a1', 0.96, p_used => 0.55, market_p => 0.55, beta => 'beta0'), true);
SELECT expect_err('bank:bank_bet_one_per_fixture:second_bet_same_match', bet('controlada-v3', 'v3x_a2', 0.5, p_used => 0.55, market_p => 0.55, beta => 'beta0'));
SELECT expect_sql('bank:ok:controlada_v3_0.94_same_day', bet('controlada-v3', 'v3x_b', 0.94, p_used => 0.55, market_p => 0.55, beta => 'beta0'), true);
SELECT expect_sql('bank:ok:controlada_v3_0.92_same_day', bet('controlada-v3', 'v3x_c', 0.92, p_used => 0.55, market_p => 0.55, beta => 'beta0'), true);
SELECT expect_err('bank:bank_bet_daily_cap:v3_2.82_plus_0.50_gt_3', bet('controlada-v3', 'v3x_d', 0.5, p_used => 0.55, market_p => 0.55, beta => 'beta0'));
SELECT expect_sql('bank:ok:controlada_v3_other_kickoff_day', bet('controlada-v3', 'v3x_day2', 0.5, p_used => 0.55, market_p => 0.55, beta => 'beta0'), true);
SELECT expect_err('bank:bank_bet_fill_later:v3_outcome_at_insert', bet('controlada-v3', 'v3x_fill', 0.5, p_used => 0.55, market_p => 0.55, beta => 'beta0', res => 'won'));
-- v3 settlement is NET of the taker fee; audit columns are frozen.
SELECT fx_paper_outcome('v3x_a1', 'won');
SELECT expect_err('bank:bank_bet_entry_frozen:v3_p_used', upd('controlada-v3', 'v3x_a1', 'p_used = 0.7'));
SELECT expect_err('bank:bank_bet_entry_frozen:v3_beta_version', upd('controlada-v3', 'v3x_a1', $$beta_version = 'beta1'$$));
SELECT expect_err('bank:bank_bet_bad_pnl:v3_gross_refused', upd('controlada-v3', 'v3x_a1', $$outcome = 'won', pnl = 0.96$$));
SELECT expect_sql('bank:ok:v3_net_pnl_accepted', upd('controlada-v3', 'v3x_a1',
  format($$outcome = 'won', pnl = %s$$, floor(0.96 * (1 / (0.5 + 0.05 * 0.5 * 0.5) - 1) * 100) / 100)), true);
-- Stop rule. Settled path 50 -> 50,91 (peak) -> 40,81 is a 19,8% drawdown: still allowed.
SELECT fx_settled_bet('controlada-v3', 'v3x_hist1', 10.10, -10.10);
SELECT expect_sql('bank:ok:v3_drawdown_19.8pct_still_bets', bet('controlada-v3', 'v3x_day3', 0.5, p_used => 0.55, market_p => 0.55, beta => 'beta0'), true);
-- One more settled loss: 50,91 -> 39,81 is 21,8% >= 20%: every new bet of the bank is refused, for good.
SELECT fx_settled_bet('controlada-v3', 'v3x_hist2', 1.0, -1.0);
SELECT expect_err('bank:bank_bet_stop_drawdown:after_20pct_drawdown', bet('controlada-v3', 'v3x_stop', 0.5, p_used => 0.55, market_p => 0.55, beta => 'beta0'));
RESET ROLE;
