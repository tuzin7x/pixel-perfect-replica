-- Fictitious bankrolls v2 (bank manager review 2026-11-09; owner: "do
-- everything the agents say"). v1 banks are archived: no new bets, open bets
-- still settle. v2 banks take only live-book entries with a known size, at
-- most 30 min old when the bet is placed; the aggressive bank keeps stakes in
-- play <= 50% of its balance, the controlled bank bets only `would_bet`
-- entries and at most 6% of its balance per kickoff day (UTC). Rules mirror
-- src/lib/engine/bankrolls.ts; the trigger re-checks all of them under the
-- per-bank advisory lock.
ALTER TABLE public.bank_bets DROP CONSTRAINT IF EXISTS bank_bets_bank_check;
ALTER TABLE public.bank_bets ADD CONSTRAINT bank_bets_bank_check
  CHECK (bank IN ('agressiva-v1','controlada-v1','agressiva-v2','controlada-v2'));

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
    IF 1 / NEW.entry_ask < 1.5 - 1e-9 THEN
      RAISE EXCEPTION 'bank_bet_odds_below_minimum' USING ERRCODE = 'check_violation';
    END IF;
    IF pb.entry_source <> 'live_book' OR pb.entry_ask_size IS NULL OR pb.entry_observed_at < now() - interval '30 minutes' THEN
      RAISE EXCEPTION 'bank_bet_stale_entry' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.stake > pb.entry_ask_size * pb.entry_ask + 0.005 THEN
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
