-- Existing production triggers on these tables (pg_get_triggerdef, 2026-11-09).
CREATE TRIGGER shadow_forecasts_guard BEFORE INSERT OR DELETE OR UPDATE ON public.shadow_forecasts FOR EACH ROW EXECUTE FUNCTION guard_shadow_forecast();
CREATE TRIGGER value_bets_paper_guard BEFORE INSERT OR DELETE OR UPDATE ON public.value_bets_paper FOR EACH ROW EXECUTE FUNCTION guard_value_bet_paper();
