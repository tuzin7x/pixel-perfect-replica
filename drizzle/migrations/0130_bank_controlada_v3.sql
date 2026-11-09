-- Bank manager review, round 2 (2026-11-09, pre-registered in docs/agents/diario-decisoes.md
-- "Gestor de Banca rodada 2 - controlada-v3 pre-registrada" BEFORE this code).
-- Must run AFTER 0055/0056/0057. Built on the LIVE body of guard_bank_bet() (verified with
-- pg_get_functiondef on 2026-11-09, md5 645d0a1f1309b227a999f560b78806ef = body of 0057); every
-- v2 check is kept unchanged. guard_value_bet_paper() is NOT redefined.
--
-- 1. value_bets_paper: the OTHER side of the same live book of the entry (entry_opp_ask,
--    entry_opp_bid), nullable (older rows have none and are never bet by controlada-v3). A small
--    separate trigger checks, on INSERT, that both are present together, form a valid side and agree
--    with the recorded market_fair (picked mid / (picked mid + other mid), +-1e-6), and freezes them.
-- 2. bank_bets: p_used / market_p / beta_version (audit of the probability the bank used).
-- 3. New bank 'controlada-v3' (rules in engine/bankrolls.ts, `v3Decision`):
--    m = no-margin fair of the same live book (both spreads <= 0,05, sum of mids >= 0,98);
--    p = sigmoid(logit(m) + sum beta x) with beta frozen at 'beta0' (all 0) => p = m;
--    bet only if p / (ask + 0,05 ask (1 - ask)) - 1 >= 3%, odds >= 1,50, known size, book <= 30 min,
--    first_sight only, one bet per fixture; stake <= 1/4 Kelly on the NET odd capped at 2% of the
--    available balance, <= 6% of the balance per UTC kickoff day, >= US$ 0,50; P&L net of the fee;
--    a max drawdown of 20% from the peak blocks every new bet of the bank (permanent).

ALTER TABLE public.value_bets_paper ADD COLUMN IF NOT EXISTS entry_opp_ask numeric;
ALTER TABLE public.value_bets_paper ADD COLUMN IF NOT EXISTS entry_opp_bid numeric;
ALTER TABLE public.bank_bets ADD COLUMN IF NOT EXISTS p_used numeric;
ALTER TABLE public.bank_bets ADD COLUMN IF NOT EXISTS market_p numeric;
ALTER TABLE public.bank_bets ADD COLUMN IF NOT EXISTS beta_version text;

ALTER TABLE public.bank_bets DROP CONSTRAINT IF EXISTS bank_bets_bank_check;
ALTER TABLE public.bank_bets ADD CONSTRAINT bank_bets_bank_check
  CHECK (bank IN ('agressiva-v1','controlada-v1','agressiva-v2','controlada-v2','controlada-v3'));

CREATE OR REPLACE FUNCTION public.guard_value_bet_paper_opp()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE mp numeric; mo numeric;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.entry_opp_ask IS NULL AND NEW.entry_opp_bid IS NULL THEN RETURN NEW; END IF;
    IF NEW.entry_opp_ask IS NULL OR NEW.entry_opp_bid IS NULL
       OR NOT (NEW.entry_opp_bid > 0 AND NEW.entry_opp_bid <= NEW.entry_opp_ask AND NEW.entry_opp_ask < 1)
       OR NEW.market_fair IS NULL OR NEW.entry_bid IS NULL THEN
      RAISE EXCEPTION 'value_bet_paper_bad_opp_side' USING ERRCODE = 'check_violation';
    END IF;
    mp := (NEW.entry_ask + NEW.entry_bid) / 2;
    mo := (NEW.entry_opp_ask + NEW.entry_opp_bid) / 2;
    IF abs(NEW.market_fair - mp / (mp + mo)) > 1e-6 THEN
      RAISE EXCEPTION 'value_bet_paper_opp_not_same_book' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.entry_opp_ask, NEW.entry_opp_bid) IS DISTINCT FROM (OLD.entry_opp_ask, OLD.entry_opp_bid) THEN
    RAISE EXCEPTION 'value_bet_paper_entry_frozen' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_value_bet_paper_opp() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS value_bets_paper_opp_guard ON public.value_bets_paper;
CREATE TRIGGER value_bets_paper_opp_guard BEFORE INSERT OR UPDATE ON public.value_bets_paper
  FOR EACH ROW EXECUTE FUNCTION public.guard_value_bet_paper_opp();

CREATE OR REPLACE FUNCTION public.guard_bank_bet()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE kick timestamptz; avail numeric; bal numeric; inplay numeric; dayst numeric; pb record; p_out text;
        mp numeric; mo numeric; mfair numeric; netask numeric; o numeric; kelly numeric; maxdd numeric;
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
    IF NEW.bank = 'controlada-v3' THEN
      -- Stop rule: max drawdown of the settled balance path (settlement order) >= 20% blocks for good,
      -- checked first: no new bet of any kind once it is hit (settled history only grows).
      SELECT COALESCE(max((pk - bal_i) / pk), 0) INTO maxdd FROM (
        SELECT bal_i, greatest(50, max(bal_i) OVER w) AS pk FROM (
          SELECT 50 + sum(pnl) OVER w0 AS bal_i, settled_at, recorded_at, id FROM public.bank_bets
            WHERE bank = NEW.bank AND outcome IS NOT NULL
            WINDOW w0 AS (ORDER BY settled_at, recorded_at, id ROWS UNBOUNDED PRECEDING)
        ) s WINDOW w AS (ORDER BY settled_at, recorded_at, id ROWS UNBOUNDED PRECEDING)
      ) t;
      IF maxdd >= 0.2 - 1e-9 THEN
        RAISE EXCEPTION 'bank_bet_stop_drawdown' USING ERRCODE = 'check_violation';
      END IF;
      IF NEW.stake < 0.5 THEN
        RAISE EXCEPTION 'bank_bet_below_minimum_stake' USING ERRCODE = 'check_violation';
      END IF;
      -- Market price m: no-margin fair of the SAME live book (both sides, tight, sane sum).
      IF pb.entry_bid IS NULL OR pb.entry_opp_ask IS NULL OR pb.entry_opp_bid IS NULL OR pb.market_fair IS NULL
         OR pb.entry_ask - pb.entry_bid > 0.05 + 1e-9 OR pb.entry_opp_ask - pb.entry_opp_bid > 0.05 + 1e-9 THEN
        RAISE EXCEPTION 'bank_bet_market_book' USING ERRCODE = 'check_violation';
      END IF;
      mp := (pb.entry_ask + pb.entry_bid) / 2;
      mo := (pb.entry_opp_ask + pb.entry_opp_bid) / 2;
      IF mp + mo < 0.98 - 1e-9 THEN
        RAISE EXCEPTION 'bank_bet_market_book' USING ERRCODE = 'check_violation';
      END IF;
      mfair := mp / (mp + mo);
      -- beta0: every beta is 0, so p = m. Another beta is another bank.
      IF NEW.beta_version IS DISTINCT FROM 'beta0' OR NEW.market_p IS NULL OR NEW.p_used IS NULL
         OR abs(NEW.market_p - mfair) > 1e-6 OR abs(NEW.p_used - mfair) > 1e-6 THEN
        RAISE EXCEPTION 'bank_bet_bad_probability' USING ERRCODE = 'check_violation';
      END IF;
      netask := NEW.entry_ask + 0.05 * NEW.entry_ask * (1 - NEW.entry_ask);
      IF NEW.p_used / netask - 1 < 0.03 - 1e-9 THEN
        RAISE EXCEPTION 'bank_bet_no_net_value' USING ERRCODE = 'check_violation';
      END IF;
      o := 1 / netask;
      kelly := least(0.02, 0.25 * (NEW.p_used * o - 1) / (o - 1));
    ELSIF NEW.p_used IS NOT NULL OR NEW.market_p IS NOT NULL OR NEW.beta_version IS NOT NULL THEN
      RAISE EXCEPTION 'bank_bet_probability_not_used' USING ERRCODE = 'check_violation';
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
    IF NEW.bank IN ('controlada-v2','controlada-v3') THEN
      SELECT COALESCE(SUM(b.stake), 0) INTO dayst FROM public.bank_bets b JOIN public.matches m ON m.id = b.match_id
        WHERE b.bank = NEW.bank AND (m.scheduled_at AT TIME ZONE 'UTC')::date = (kick AT TIME ZONE 'UTC')::date;
      IF dayst + NEW.stake > 0.06 * bal + 0.005 THEN
        RAISE EXCEPTION 'bank_bet_daily_cap' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    IF NEW.bank = 'controlada-v3' THEN
      IF NEW.stake > kelly * avail + 0.005 THEN
        RAISE EXCEPTION 'bank_bet_over_kelly_cap' USING ERRCODE = 'check_violation';
      END IF;
      IF EXISTS (SELECT 1 FROM public.bank_bets WHERE bank = NEW.bank AND match_id = NEW.match_id) THEN
        RAISE EXCEPTION 'bank_bet_one_per_fixture' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    NEW.available_before := avail;
    IF NEW.outcome IS NOT NULL OR NEW.pnl IS NOT NULL THEN
      RAISE EXCEPTION 'bank_bet_fill_later' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.id, NEW.bank, NEW.paper_bet_id, NEW.match_id, NEW.picked_team_id, NEW.entry_ask, NEW.stake, NEW.available_before, NEW.recorded_at,
      NEW.p_used, NEW.market_p, NEW.beta_version)
     IS DISTINCT FROM
     (OLD.id, OLD.bank, OLD.paper_bet_id, OLD.match_id, OLD.picked_team_id, OLD.entry_ask, OLD.stake, OLD.available_before, OLD.recorded_at,
      OLD.p_used, OLD.market_p, OLD.beta_version) THEN
    RAISE EXCEPTION 'bank_bet_entry_frozen' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.outcome IS NOT NULL AND (NEW.outcome, NEW.pnl, NEW.settled_at) IS DISTINCT FROM (OLD.outcome, OLD.pnl, OLD.settled_at) THEN
    RAISE EXCEPTION 'bank_bet_outcome_once' USING ERRCODE = 'check_violation';
  END IF;
  -- Auditor review 2026-11-09: the result is the linked paper outcome and the P&L is recomputed
  -- (controlada-v3: net of the Polymarket taker fee 0,05 x ask x (1 - ask) per share).
  IF OLD.outcome IS NULL THEN
    IF NEW.outcome IS NULL THEN
      IF NEW.pnl IS NOT NULL OR NEW.settled_at IS NOT NULL THEN
        RAISE EXCEPTION 'bank_bet_partial_result' USING ERRCODE = 'check_violation';
      END IF;
    ELSE
      SELECT outcome INTO p_out FROM public.value_bets_paper WHERE id = OLD.paper_bet_id;
      IF NEW.outcome IS DISTINCT FROM p_out THEN
        RAISE EXCEPTION 'bank_bet_outcome_mismatch' USING ERRCODE = 'check_violation';
      END IF;
      IF NEW.pnl IS NULL OR abs(NEW.pnl - CASE NEW.outcome
            WHEN 'won' THEN CASE WHEN OLD.bank = 'controlada-v3'
                                 THEN OLD.stake * (1 / (OLD.entry_ask + 0.05 * OLD.entry_ask * (1 - OLD.entry_ask)) - 1)
                                 ELSE OLD.stake * (1 / OLD.entry_ask - 1) END
            WHEN 'lost' THEN -OLD.stake ELSE 0 END) > 0.01 + 1e-9 THEN
        RAISE EXCEPTION 'bank_bet_bad_pnl' USING ERRCODE = 'check_violation';
      END IF;
      NEW.settled_at := now();
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_bank_bet() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
