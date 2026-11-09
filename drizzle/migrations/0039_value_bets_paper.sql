-- Paper value-betting ledger (owner decision 2026-11-08; agents' review
-- 2026-11-09: "the price at pick time is not recorded, so CLV is unmeasurable").
-- One row per recorded pregame pick: the executable Polymarket ask of the
-- picked side frozen BEFORE kickoff, the simulated 1/4-Kelly stake (nothing is
-- wagered), then closing fair price/CLV and the result, each filled once.
-- Admin-only, append-only; only the service role writes.
CREATE TABLE IF NOT EXISTS public.value_bets_paper (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opinion_id uuid NOT NULL UNIQUE REFERENCES public.pregame_opinions(id) ON DELETE RESTRICT,
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE RESTRICT,
  picked_team_id uuid NOT NULL,
  basis text NOT NULL,
  model_p numeric NOT NULL CHECK (model_p > 0 AND model_p < 1),
  market_id text NOT NULL,
  entry_ask numeric NOT NULL CHECK (entry_ask > 0 AND entry_ask < 1),
  entry_bid numeric NOT NULL CHECK (entry_bid > 0 AND entry_bid < 1),
  entry_observed_at timestamptz NOT NULL,
  entry_source text NOT NULL CHECK (entry_source IN ('pick_quote','odds_tick')),
  edge numeric NOT NULL,
  kelly_stake numeric NOT NULL CHECK (kelly_stake >= 0 AND kelly_stake <= 0.02),
  would_bet boolean NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  closing_fair numeric CHECK (closing_fair IS NULL OR (closing_fair > 0 AND closing_fair < 1)),
  closing_observed_at timestamptz,
  clv numeric,
  outcome text CHECK (outcome IS NULL OR outcome IN ('won','lost','void')),
  unit_pnl numeric,
  settled_at timestamptz
);
CREATE INDEX IF NOT EXISTS value_bets_paper_match ON public.value_bets_paper (match_id);
CREATE INDEX IF NOT EXISTS value_bets_paper_open ON public.value_bets_paper (recorded_at) WHERE outcome IS NULL;

REVOKE ALL ON public.value_bets_paper FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.value_bets_paper TO authenticated;
GRANT ALL ON public.value_bets_paper TO service_role;
ALTER TABLE public.value_bets_paper ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read paper bets" ON public.value_bets_paper;
CREATE POLICY "Admins read paper bets" ON public.value_bets_paper FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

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
      NEW.entry_bid, NEW.entry_observed_at, NEW.entry_source, NEW.edge, NEW.kelly_stake, NEW.would_bet, NEW.recorded_at)
     IS DISTINCT FROM
     (OLD.id, OLD.opinion_id, OLD.match_id, OLD.picked_team_id, OLD.basis, OLD.model_p, OLD.market_id, OLD.entry_ask,
      OLD.entry_bid, OLD.entry_observed_at, OLD.entry_source, OLD.edge, OLD.kelly_stake, OLD.would_bet, OLD.recorded_at) THEN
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
DROP TRIGGER IF EXISTS value_bets_paper_guard ON public.value_bets_paper;
CREATE TRIGGER value_bets_paper_guard BEFORE INSERT OR UPDATE OR DELETE ON public.value_bets_paper
  FOR EACH ROW EXECUTE FUNCTION public.guard_value_bet_paper();
