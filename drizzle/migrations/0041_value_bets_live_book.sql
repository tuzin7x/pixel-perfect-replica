-- Paper entries from the live Polymarket book (agents' review 2026-11-09: the
-- quote frozen with the pick could be 6-17h old, so the "entry" was not a price
-- anyone could take when the row was written). New entries carry the size
-- offered at the ask, the market's fair probability of the picked side and the
-- guard flag (wide spread / > 15 pp disagreement: recorded, never bet). The DB
-- now also requires the book to be at most 30 min older than the recording.
ALTER TABLE public.value_bets_paper ADD COLUMN IF NOT EXISTS entry_ask_size numeric CHECK (entry_ask_size IS NULL OR entry_ask_size >= 0);
ALTER TABLE public.value_bets_paper ADD COLUMN IF NOT EXISTS market_fair numeric CHECK (market_fair IS NULL OR (market_fair > 0 AND market_fair < 1));
ALTER TABLE public.value_bets_paper ADD COLUMN IF NOT EXISTS flag text CHECK (flag IS NULL OR flag IN ('spread','divergence'));
ALTER TABLE public.value_bets_paper DROP CONSTRAINT IF EXISTS value_bets_paper_entry_source_check;
ALTER TABLE public.value_bets_paper ADD CONSTRAINT value_bets_paper_entry_source_check
  CHECK (entry_source IN ('pick_quote','odds_tick','live_book'));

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
      NEW.entry_ask_size, NEW.market_fair, NEW.flag)
     IS DISTINCT FROM
     (OLD.id, OLD.opinion_id, OLD.match_id, OLD.picked_team_id, OLD.basis, OLD.model_p, OLD.market_id, OLD.entry_ask,
      OLD.entry_bid, OLD.entry_observed_at, OLD.entry_source, OLD.edge, OLD.kelly_stake, OLD.would_bet, OLD.recorded_at,
      OLD.entry_ask_size, OLD.market_fair, OLD.flag) THEN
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
