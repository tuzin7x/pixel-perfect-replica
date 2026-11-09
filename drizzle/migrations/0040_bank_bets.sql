-- Two fictitious US$ 50 bankrolls (owner decision 2026-11-09; rules in
-- src/lib/engine/bankrolls.ts). One row per (bank, paper bet): the stake is
-- frozen before kickoff at the paper entry's executable ask; the result and
-- P&L are filled once. Balance is always derived from these rows (never
-- stored or edited); a rule change is a new bank id. Admin-only, append-only.
CREATE TABLE IF NOT EXISTS public.bank_bets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank text NOT NULL CHECK (bank IN ('agressiva-v1','controlada-v1')),
  paper_bet_id uuid NOT NULL REFERENCES public.value_bets_paper(id) ON DELETE RESTRICT,
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE RESTRICT,
  picked_team_id uuid NOT NULL,
  entry_ask numeric NOT NULL CHECK (entry_ask > 0 AND entry_ask < 1),
  stake numeric NOT NULL CHECK (stake > 0),
  available_before numeric NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  outcome text CHECK (outcome IS NULL OR outcome IN ('won','lost','void')),
  pnl numeric,
  settled_at timestamptz,
  UNIQUE (bank, paper_bet_id)
);
CREATE INDEX IF NOT EXISTS bank_bets_bank_time ON public.bank_bets (bank, recorded_at);

REVOKE ALL ON public.bank_bets FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bank_bets TO authenticated;
GRANT ALL ON public.bank_bets TO service_role;
ALTER TABLE public.bank_bets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read bank bets" ON public.bank_bets;
CREATE POLICY "Admins read bank bets" ON public.bank_bets FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE OR REPLACE FUNCTION public.guard_bank_bet()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE kick timestamptz; avail numeric; pb record;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'bank_bet_immutable' USING ERRCODE = 'check_violation'; END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.recorded_at := now();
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
    IF NEW.bank = 'agressiva-v1' AND NEW.stake < 10 THEN
      RAISE EXCEPTION 'bank_bet_below_minimum_stake' USING ERRCODE = 'check_violation';
    END IF;
    -- Serialize per bank so two concurrent inserts cannot overspend.
    PERFORM pg_advisory_xact_lock(hashtext('bank_bets:' || NEW.bank));
    SELECT 50 + COALESCE(SUM(pnl) FILTER (WHERE outcome IS NOT NULL), 0)
              - COALESCE(SUM(stake) FILTER (WHERE outcome IS NULL), 0)
      INTO avail FROM public.bank_bets WHERE bank = NEW.bank;
    IF NEW.stake > avail + 0.005 THEN
      RAISE EXCEPTION 'bank_bet_over_available_balance' USING ERRCODE = 'check_violation';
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
DROP TRIGGER IF EXISTS bank_bets_guard ON public.bank_bets;
CREATE TRIGGER bank_bets_guard BEFORE INSERT OR UPDATE OR DELETE ON public.bank_bets
  FOR EACH ROW EXECUTE FUNCTION public.guard_bank_bet();
