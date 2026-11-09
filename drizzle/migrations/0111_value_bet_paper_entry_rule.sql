-- Auditor review 2026-11-09 (round 2): the paper ledger guard accepted the
-- entry numbers (model_p, edge, flag, would_bet, kelly_stake) as sent by the
-- application. On INSERT it now recomputes them from the linked pick and the
-- recorded book columns and refuses (23514) anything that differs. Exact
-- mirror of engine/value-ledger.ts (`pickedSideProbability`, `executableSide`,
-- `valueGuard`, `paperEntry`) and value-ledger.server.ts (`paperRow`); the TS is
-- the reference, change both together:
--   * model_p = picked-side probability of the linked pregame_opinions row:
--     inputs.probability1 when the pick is team1, 1 - probability1 when team2
--     (every basis stores team1's number there: model/moderate/consensus = Elo,
--     ml = ML forecast, ensemble = ensemble); |diff| <= 1e-9; basis must match;
--   * entry_source live_book or odds_tick (the frozen pick quote is no longer an
--     entry since 0041); bid <= ask and spread <= 0,10 (+1e-9);
--   * edge = model_p / ask - 1 (|diff| <= 1e-6);
--   * flag = first of: spread > 0,05 (+1e-9) 'spread'; no market fair or
--     |model_p - fair| > 0,15 'divergence'; late_window with line_move <= -0,02
--     (+1e-9) 'line_against'; else null. Accepted if it matches with the
--     thresholds shifted by +-1e-9 (float vs numeric at the exact boundary);
--   * would_bet = edge >= 0,03 AND flag IS NULL (so market_fair is not null);
--   * kelly_stake = would_bet ? min(0,02, max(0, 1/4 x edge / (1/ask - 1))) : 0
--     (|diff| <= 1e-6);
--   * line_move = picked-side mid at entry - line_ref_mid, with line_ref_mid and
--     line_ref_at both present iff line_move is, and line_ref_at <= the entry.
-- Divergence from the requested rule, TS kept as the truth: `would_bet` may be
-- true for an `odds_tick` entry (TS `paperRow` applies the same guard to both
-- sources). Such rows never count as evidence (`countsAsEvidence` needs
-- live_book) and no bank can bet them (`guard_bank_bet` needs live_book + size).
-- UPDATE/DELETE behaviour is unchanged from 0057.
CREATE OR REPLACE FUNCTION public.value_bet_paper_expected_flag(
  p numeric, spread numeric, fair numeric, policy text, move numeric, slack numeric)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT CASE
    WHEN spread > 0.05 + 1e-9 + slack THEN 'spread'
    WHEN fair IS NULL OR abs(p - fair) > 0.15 + slack THEN 'divergence'
    WHEN policy = 'late_window' AND move IS NOT NULL AND move <= -0.02 + 1e-9 - slack THEN 'line_against'
  END
$$;

CREATE OR REPLACE FUNCTION public.guard_value_bet_paper()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE kick timestamptz; mk record; op_out text; op record; p1 numeric; p numeric; spread numeric;
  k numeric; wb boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'value_bet_paper_immutable' USING ERRCODE = 'check_violation'; END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.recorded_at := now();
    SELECT scheduled_at INTO kick FROM public.matches WHERE id = NEW.match_id;
    IF kick IS NULL OR now() >= kick OR NEW.entry_observed_at >= kick OR NEW.entry_observed_at > now() + interval '1 minute' THEN
      RAISE EXCEPTION 'value_bet_paper_after_kickoff' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.entry_observed_at < now() - interval '30 minutes' THEN
      RAISE EXCEPTION 'value_bet_paper_stale_quote' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.entry_policy = 'late_window' AND (kick - now() > interval '90 minutes' OR kick - now() < interval '30 minutes') THEN
      RAISE EXCEPTION 'value_bet_paper_outside_late_window' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.entry_policy = 'late_window' AND NEW.line_move IS NOT NULL AND NEW.line_move <= -0.02 + 1e-9 AND NEW.would_bet THEN
      RAISE EXCEPTION 'value_bet_paper_line_against' USING ERRCODE = 'check_violation';
    END IF;
    SELECT o.team1_id, o.team2_id, o.picked_team_id, o.basis, o.inputs INTO op FROM public.pregame_opinions o
      WHERE o.id = NEW.opinion_id AND o.match_id = NEW.match_id AND o.picked_team_id = NEW.picked_team_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'value_bet_paper_not_a_recorded_pick' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.closing_fair IS NOT NULL OR NEW.clv IS NOT NULL OR NEW.outcome IS NOT NULL OR NEW.unit_pnl IS NOT NULL THEN
      RAISE EXCEPTION 'value_bet_paper_fill_later' USING ERRCODE = 'check_violation';
    END IF;
    -- Recomputed entry (auditor round 2).
    IF NEW.basis IS DISTINCT FROM op.basis THEN
      RAISE EXCEPTION 'value_bet_paper_basis_mismatch' USING ERRCODE = 'check_violation';
    END IF;
    p1 := CASE WHEN jsonb_typeof(op.inputs -> 'probability1') = 'number' THEN (op.inputs ->> 'probability1')::numeric END;
    p := CASE WHEN p1 IS NULL OR p1 <= 0 OR p1 >= 1 THEN NULL
              WHEN op.picked_team_id = op.team1_id THEN p1
              WHEN op.picked_team_id = op.team2_id THEN 1 - p1 END;
    IF p IS NULL OR abs(NEW.model_p - p) > 1e-9 THEN
      RAISE EXCEPTION 'value_bet_paper_bad_model_p' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.entry_source NOT IN ('live_book', 'odds_tick') THEN
      RAISE EXCEPTION 'value_bet_paper_bad_source' USING ERRCODE = 'check_violation';
    END IF;
    spread := NEW.entry_ask - NEW.entry_bid;
    IF spread < 0 OR spread > 0.10 + 1e-9 THEN
      RAISE EXCEPTION 'value_bet_paper_not_executable' USING ERRCODE = 'check_violation';
    END IF;
    IF abs(NEW.edge - (p / NEW.entry_ask - 1)) > 1e-6 THEN
      RAISE EXCEPTION 'value_bet_paper_bad_edge' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.line_move IS NULL THEN
      IF NEW.line_ref_mid IS NOT NULL OR NEW.line_ref_at IS NOT NULL THEN
        RAISE EXCEPTION 'value_bet_paper_bad_line_move' USING ERRCODE = 'check_violation';
      END IF;
    ELSIF NEW.line_ref_mid IS NULL OR NEW.line_ref_at IS NULL OR NEW.line_ref_at > NEW.entry_observed_at
       OR abs(NEW.line_move - ((NEW.entry_ask + NEW.entry_bid) / 2 - NEW.line_ref_mid)) > 1e-9 THEN
      RAISE EXCEPTION 'value_bet_paper_bad_line_move' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.flag IS DISTINCT FROM public.value_bet_paper_expected_flag(p, spread, NEW.market_fair, NEW.entry_policy, NEW.line_move, 1e-9)
       AND NEW.flag IS DISTINCT FROM public.value_bet_paper_expected_flag(p, spread, NEW.market_fair, NEW.entry_policy, NEW.line_move, -1e-9) THEN
      RAISE EXCEPTION 'value_bet_paper_bad_flag' USING ERRCODE = 'check_violation';
    END IF;
    wb := NEW.edge >= 0.03 AND NEW.flag IS NULL;
    IF NEW.would_bet IS DISTINCT FROM wb THEN
      RAISE EXCEPTION 'value_bet_paper_bad_would_bet' USING ERRCODE = 'check_violation';
    END IF;
    k := CASE WHEN NOT wb THEN 0
              ELSE least(0.02, greatest(0, CASE WHEN NEW.edge > 0 THEN NEW.edge / (1 / NEW.entry_ask - 1) ELSE 0 END * 0.25)) END;
    IF abs(NEW.kelly_stake - k) > 1e-6 THEN
      RAISE EXCEPTION 'value_bet_paper_bad_kelly' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.id, NEW.opinion_id, NEW.match_id, NEW.picked_team_id, NEW.basis, NEW.model_p, NEW.market_id, NEW.entry_ask,
      NEW.entry_bid, NEW.entry_observed_at, NEW.entry_source, NEW.edge, NEW.kelly_stake, NEW.would_bet, NEW.recorded_at,
      NEW.entry_ask_size, NEW.market_fair, NEW.flag, NEW.entry_policy, NEW.line_ref_mid, NEW.line_ref_at, NEW.line_move)
     IS DISTINCT FROM
     (OLD.id, OLD.opinion_id, OLD.match_id, OLD.picked_team_id, OLD.basis, OLD.model_p, OLD.market_id, OLD.entry_ask,
      OLD.entry_bid, OLD.entry_observed_at, OLD.entry_source, OLD.edge, OLD.kelly_stake, OLD.would_bet, OLD.recorded_at,
      OLD.entry_ask_size, OLD.market_fair, OLD.flag, OLD.entry_policy, OLD.line_ref_mid, OLD.line_ref_at, OLD.line_move) THEN
    RAISE EXCEPTION 'value_bet_paper_entry_frozen' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.closing_fair IS NOT NULL AND (NEW.closing_fair, NEW.closing_observed_at, NEW.clv) IS DISTINCT FROM (OLD.closing_fair, OLD.closing_observed_at, OLD.clv) THEN
    RAISE EXCEPTION 'value_bet_paper_closing_once' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.outcome IS NOT NULL AND (NEW.outcome, NEW.unit_pnl, NEW.settled_at) IS DISTINCT FROM (OLD.outcome, OLD.unit_pnl, OLD.settled_at) THEN
    RAISE EXCEPTION 'value_bet_paper_outcome_once' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.closing_fair IS NULL THEN
    IF NEW.closing_fair IS NULL THEN
      IF NEW.closing_observed_at IS NOT NULL OR NEW.clv IS NOT NULL THEN
        RAISE EXCEPTION 'value_bet_paper_partial_close' USING ERRCODE = 'check_violation';
      END IF;
    ELSE
      SELECT status, scheduled_at INTO mk FROM public.matches WHERE id = OLD.match_id;
      IF NEW.closing_observed_at IS NULL OR NEW.clv IS NULL
         OR NEW.closing_observed_at <= OLD.entry_observed_at
         OR mk.scheduled_at IS NULL OR now() < mk.scheduled_at
         OR mk.status IS NULL OR mk.status NOT IN ('live','finished')
         OR NEW.closing_observed_at >= mk.scheduled_at
         OR mk.scheduled_at - NEW.closing_observed_at > interval '30 minutes' THEN
        RAISE EXCEPTION 'value_bet_paper_bad_close_window' USING ERRCODE = 'check_violation';
      END IF;
      IF abs(NEW.clv - (NEW.closing_fair / OLD.entry_ask - 1)) > 1e-6 THEN
        RAISE EXCEPTION 'value_bet_paper_bad_clv' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;
  IF OLD.outcome IS NULL THEN
    IF NEW.outcome IS NULL THEN
      IF NEW.unit_pnl IS NOT NULL OR NEW.settled_at IS NOT NULL THEN
        RAISE EXCEPTION 'value_bet_paper_partial_result' USING ERRCODE = 'check_violation';
      END IF;
    ELSE
      SELECT outcome INTO op_out FROM public.pregame_opinions WHERE id = OLD.opinion_id;
      IF NEW.outcome IS DISTINCT FROM op_out THEN
        RAISE EXCEPTION 'value_bet_paper_outcome_mismatch' USING ERRCODE = 'check_violation';
      END IF;
      IF NEW.unit_pnl IS NULL OR abs(NEW.unit_pnl - CASE NEW.outcome WHEN 'won' THEN 1 / OLD.entry_ask - 1
                                                   WHEN 'lost' THEN -1 ELSE 0 END) > 1e-6 THEN
        RAISE EXCEPTION 'value_bet_paper_bad_pnl' USING ERRCODE = 'check_violation';
      END IF;
      NEW.settled_at := now();
    END IF;
  END IF;
  RETURN NEW;
END $$;

REVOKE EXECUTE ON FUNCTION public.value_bet_paper_expected_flag(numeric, numeric, numeric, text, numeric, numeric) FROM PUBLIC, anon, authenticated;
-- The guard runs as the inserting role (service_role), which calls the helper.
GRANT EXECUTE ON FUNCTION public.value_bet_paper_expected_flag(numeric, numeric, numeric, text, numeric, numeric) TO service_role;

NOTIFY pgrst, 'reload schema';
