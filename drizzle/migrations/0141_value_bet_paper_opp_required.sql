-- Auditor v1 (D2), 2026-11-09. Deve rodar DEPOIS de 0130. Redefine SÓ guard_value_bet_paper_opp()
-- (corpo vivo conferido com pg_proc em 2026-11-09: md5(prosrc) 07e1942d6767c7866e846f8a853749af = 0130).
--
-- Antes, uma entrada com market_fair e SEM o outro lado do livro (entry_opp_ask/bid nulos) passava:
-- a controlada-v3 então não tinha o m do mesmo livro e a auditoria não conseguia refazer o fair.
-- Agora, no INSERT, market_fair não nulo exige os dois lados.
--
-- Fontes cobertas: live_book E odds_tick. Decisão pelo código (value-ledger.server.ts, paperRow): o
-- market_fair só existe quando marketFair1() acha os DOIS lados executáveis (spread <= 0,10), e o
-- mesmo paperRow grava entry_opp_* = executableSide(do outro lado) para as duas fontes; logo o TS
-- nunca grava fair sem opp. As 25 linhas live_book com fair e sem opp em produção são de antes de
-- 0130 (último registro 18:32 UTC de 2026-11-09) e continuam intocadas (a regra vale só no INSERT).
-- O retry sem as colunas (missingOppColumns) só ocorre antes de 0130, quando esta função não existe.
-- Resto do corpo idêntico a 0130.

CREATE OR REPLACE FUNCTION public.guard_value_bet_paper_opp()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE mp numeric; mo numeric;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.entry_opp_ask IS NULL AND NEW.entry_opp_bid IS NULL THEN
      IF NEW.market_fair IS NOT NULL AND NEW.entry_source IN ('live_book', 'odds_tick') THEN
        RAISE EXCEPTION 'value_bet_paper_missing_opp_side' USING ERRCODE = 'check_violation';
      END IF;
      RETURN NEW;
    END IF;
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

NOTIFY pgrst, 'reload schema';
