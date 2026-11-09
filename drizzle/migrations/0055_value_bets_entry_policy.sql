-- Paper ledger: two entry policies per recorded pick and the line-movement guard
-- (bettor review 2026-11-09, pre-registered in docs/agents/diario-decisoes.md before any result).
--  * `first_sight` (default, every existing row): first executable book after the pick; the
--    official series, the 150 counter and the ONLY entries the banks may bet.
--  * `late_window`: one more entry while the real kickoff is 30-90 min away; comparison only.
--  * `line_move` = picked-side book midpoint at entry minus its midpoint when the pick was
--    recorded (`line_ref_mid`/`line_ref_at`); a `late_window` entry with the line >= 2 pp
--    against the pick is flagged `line_against` and never marked as a bet.
-- Append-only as before: the guard also freezes the new columns.
ALTER TABLE public.value_bets_paper ADD COLUMN IF NOT EXISTS entry_policy text NOT NULL DEFAULT 'first_sight';
ALTER TABLE public.value_bets_paper DROP CONSTRAINT IF EXISTS value_bets_paper_entry_policy_check;
ALTER TABLE public.value_bets_paper ADD CONSTRAINT value_bets_paper_entry_policy_check
  CHECK (entry_policy IN ('first_sight','late_window'));
ALTER TABLE public.value_bets_paper ADD COLUMN IF NOT EXISTS line_ref_mid numeric
  CHECK (line_ref_mid IS NULL OR (line_ref_mid > 0 AND line_ref_mid < 1));
ALTER TABLE public.value_bets_paper ADD COLUMN IF NOT EXISTS line_ref_at timestamptz;
ALTER TABLE public.value_bets_paper ADD COLUMN IF NOT EXISTS line_move numeric
  CHECK (line_move IS NULL OR (line_move > -1 AND line_move < 1));

ALTER TABLE public.value_bets_paper DROP CONSTRAINT IF EXISTS value_bets_paper_opinion_id_key;
ALTER TABLE public.value_bets_paper DROP CONSTRAINT IF EXISTS value_bets_paper_opinion_policy_key;
ALTER TABLE public.value_bets_paper ADD CONSTRAINT value_bets_paper_opinion_policy_key UNIQUE (opinion_id, entry_policy);
CREATE INDEX IF NOT EXISTS value_bets_paper_opinion ON public.value_bets_paper (opinion_id);

ALTER TABLE public.value_bets_paper DROP CONSTRAINT IF EXISTS value_bets_paper_flag_check;
ALTER TABLE public.value_bets_paper ADD CONSTRAINT value_bets_paper_flag_check
  CHECK (flag IS NULL OR flag IN ('spread','divergence','line_against'));
-- A flagged entry is recorded but never a bet (true for every existing row).
ALTER TABLE public.value_bets_paper DROP CONSTRAINT IF EXISTS value_bets_paper_flag_no_bet;
ALTER TABLE public.value_bets_paper ADD CONSTRAINT value_bets_paper_flag_no_bet
  CHECK (flag IS NULL OR would_bet = false);

CREATE OR REPLACE FUNCTION public.guard_value_bet_paper()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE kick timestamptz;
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
    IF NOT EXISTS (SELECT 1 FROM public.pregame_opinions o WHERE o.id = NEW.opinion_id
                   AND o.match_id = NEW.match_id AND o.picked_team_id = NEW.picked_team_id) THEN
      RAISE EXCEPTION 'value_bet_paper_not_a_recorded_pick' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.closing_fair IS NOT NULL OR NEW.clv IS NOT NULL OR NEW.outcome IS NOT NULL OR NEW.unit_pnl IS NOT NULL THEN
      RAISE EXCEPTION 'value_bet_paper_fill_later' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  -- UPDATE: everything frozen except closing (once) and result (once).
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
  RETURN NEW;
END $$;

-- The v2 banks keep their registered rules: they bet only first-sight entries. Same function
-- as 0046 (live body verified 2026-11-09) plus the `bank_bet_not_first_sight` check.
CREATE OR REPLACE FUNCTION public.guard_bank_bet()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE kick timestamptz; avail numeric; bal numeric; inplay numeric; dayst numeric; pb record;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'bank_bet_immutable' USING ERRCODE = 'check_violation'; END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.recorded_at := now();
    IF NEW.bank IN ('agressiva-v1','controlada-v1') THEN
      RAISE EXCEPTION 'bank_bet_bank_archived' USING ERRCODE = 'check_violation';
    END IF;
    SELECT scheduled_at INTO kick FROM public.matches WHERE id = NEW.match_id;
    IF kick IS NULL OR now() >= kick THEN
      RAISE EXCEPTION 'bank_bet_after_kickoff' USING ERRCODE = 'check_violation';
    END IF;
    SELECT * INTO pb FROM public.value_bets_paper WHERE id = NEW.paper_bet_id;
    IF pb IS NULL OR pb.match_id <> NEW.match_id OR pb.picked_team_id <> NEW.picked_team_id OR pb.entry_ask <> NEW.entry_ask THEN
      RAISE EXCEPTION 'bank_bet_not_a_paper_entry' USING ERRCODE = 'check_violation';
    END IF;
    IF pb.entry_policy IS DISTINCT FROM 'first_sight' THEN
      RAISE EXCEPTION 'bank_bet_not_first_sight' USING ERRCODE = 'check_violation';
    END IF;
    IF 1 / NEW.entry_ask < 1.5 - 1e-9 THEN
      RAISE EXCEPTION 'bank_bet_odds_below_minimum' USING ERRCODE = 'check_violation';
    END IF;
    IF pb.entry_source IS DISTINCT FROM 'live_book' OR pb.entry_ask_size IS NULL OR pb.entry_observed_at IS NULL
       OR pb.entry_observed_at < now() - interval '30 minutes' THEN
      RAISE EXCEPTION 'bank_bet_stale_entry' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.stake IS NULL OR NEW.stake > pb.entry_ask_size * pb.entry_ask + 0.005 THEN
      RAISE EXCEPTION 'bank_bet_over_depth' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.bank = 'agressiva-v2' AND NEW.stake < 10 THEN
      RAISE EXCEPTION 'bank_bet_below_minimum_stake' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.bank = 'controlada-v2' AND pb.would_bet IS NOT TRUE THEN
      RAISE EXCEPTION 'bank_bet_no_value' USING ERRCODE = 'check_violation';
    END IF;
    -- Serialize per bank so two concurrent inserts cannot overspend.
    PERFORM pg_advisory_xact_lock(hashtext('bank_bets:' || NEW.bank));
    SELECT 50 + COALESCE(SUM(pnl) FILTER (WHERE outcome IS NOT NULL), 0),
           COALESCE(SUM(stake) FILTER (WHERE outcome IS NULL), 0)
      INTO bal, inplay FROM public.bank_bets WHERE bank = NEW.bank;
    avail := bal - inplay;
    IF NEW.stake > avail + 0.005 THEN
      RAISE EXCEPTION 'bank_bet_over_available_balance' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.bank = 'controlada-v2' AND NEW.stake > 0.02 * avail + 0.005 THEN
      RAISE EXCEPTION 'bank_bet_over_kelly_cap' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.bank = 'agressiva-v2' AND inplay + NEW.stake > 0.5 * bal + 0.005 THEN
      RAISE EXCEPTION 'bank_bet_exposure' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.bank = 'controlada-v2' THEN
      SELECT COALESCE(SUM(b.stake), 0) INTO dayst FROM public.bank_bets b JOIN public.matches m ON m.id = b.match_id
        WHERE b.bank = NEW.bank AND (m.scheduled_at AT TIME ZONE 'UTC')::date = (kick AT TIME ZONE 'UTC')::date;
      IF dayst + NEW.stake > 0.06 * bal + 0.005 THEN
        RAISE EXCEPTION 'bank_bet_daily_cap' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    NEW.available_before := avail;
    IF NEW.outcome IS NOT NULL OR NEW.pnl IS NOT NULL THEN
      RAISE EXCEPTION 'bank_bet_fill_later' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.id, NEW.bank, NEW.paper_bet_id, NEW.match_id, NEW.picked_team_id, NEW.entry_ask, NEW.stake, NEW.available_before, NEW.recorded_at)
     IS DISTINCT FROM
     (OLD.id, OLD.bank, OLD.paper_bet_id, OLD.match_id, OLD.picked_team_id, OLD.entry_ask, OLD.stake, OLD.available_before, OLD.recorded_at) THEN
    RAISE EXCEPTION 'bank_bet_entry_frozen' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.outcome IS NOT NULL AND (NEW.outcome, NEW.pnl, NEW.settled_at) IS DISTINCT FROM (OLD.outcome, OLD.pnl, OLD.settled_at) THEN
    RAISE EXCEPTION 'bank_bet_outcome_once' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
