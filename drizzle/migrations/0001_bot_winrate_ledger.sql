-- Bot WinRate: immutable virtual pre-match picks, distinct per selection mode.
-- No simulated result is backfilled from historical matches. Newly registered
-- predictions must exist before the official scheduled kickoff.
CREATE TABLE IF NOT EXISTS public.bot_picks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mode text NOT NULL CHECK (mode IN ('sniper','analyst','underdog')),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE RESTRICT,
  prediction_id uuid NOT NULL REFERENCES public.predictions(id) ON DELETE RESTRICT,
  predicted_team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
  model_version text NOT NULL,
  model_probability numeric(8,6) NOT NULL CHECK (model_probability > 0 AND model_probability < 1),
  scheduled_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  reason text NOT NULL,
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  odds_decimal numeric(10,4) CHECK (odds_decimal > 1),
  odds_source text,
  odds_captured_at timestamptz,
  expected_edge numeric(10,6),
  stake_units numeric(7,3) NOT NULL DEFAULT 0 CHECK (stake_units >= 0 AND stake_units <= 2),
  stake_reason text NOT NULL,
  outcome text NOT NULL DEFAULT 'pending' CHECK (outcome IN ('pending','won','lost','void')),
  actual_winner_team_id uuid REFERENCES public.teams(id) ON DELETE RESTRICT,
  settled_at timestamptz,
  profit_units numeric(10,3),
  CONSTRAINT bot_picks_unique_mode_match UNIQUE(mode,match_id),
  CONSTRAINT bot_picks_before_kickoff CHECK (created_at < scheduled_at),
  CONSTRAINT bot_picks_quote_consistency CHECK (
    (odds_decimal IS NULL AND odds_source IS NULL AND odds_captured_at IS NULL AND stake_units=0 AND expected_edge IS NULL)
    OR
    (odds_decimal IS NOT NULL AND odds_source IS NOT NULL
      AND length(trim(odds_source))>0 AND odds_captured_at IS NOT NULL
      AND odds_captured_at<=created_at AND created_at-odds_captured_at<=interval '15 minutes')
  ),
  CONSTRAINT bot_picks_settlement_consistency CHECK (
    (outcome='pending' AND actual_winner_team_id IS NULL AND settled_at IS NULL AND profit_units IS NULL)
    OR (outcome='void' AND settled_at IS NOT NULL AND profit_units=0)
    OR (outcome IN ('won','lost') AND actual_winner_team_id IS NOT NULL
       AND settled_at IS NOT NULL AND profit_units IS NOT NULL)
  ),
  CONSTRAINT bot_picks_odds_required_for_stake CHECK (stake_units=0 OR odds_decimal IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS bot_picks_history_idx ON public.bot_picks (mode,created_at DESC);
CREATE INDEX IF NOT EXISTS bot_picks_pending_idx ON public.bot_picks (outcome,created_at) WHERE outcome='pending';
CREATE INDEX IF NOT EXISTS bot_picks_match_idx ON public.bot_picks (match_id);

GRANT SELECT ON public.bot_picks TO authenticated;
GRANT ALL ON public.bot_picks TO service_role;
ALTER TABLE public.bot_picks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signed-in users read simulated bot picks" ON public.bot_picks
  FOR SELECT TO authenticated USING (true);
-- No client INSERT/UPDATE/DELETE grants: the signed cron is the only writer.
-- A trigger protects even service-role modifications of the immutable fields.
CREATE OR REPLACE FUNCTION public.protect_bot_picks()
RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE expected_profit numeric;
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'Histórico Bot WinRate é imutável e não pode ser apagado.';
  END IF;
  IF NEW.mode IS DISTINCT FROM OLD.mode
    OR NEW.match_id IS DISTINCT FROM OLD.match_id
    OR NEW.prediction_id IS DISTINCT FROM OLD.prediction_id
    OR NEW.predicted_team_id IS DISTINCT FROM OLD.predicted_team_id
    OR NEW.model_version IS DISTINCT FROM OLD.model_version
    OR NEW.model_probability IS DISTINCT FROM OLD.model_probability
    OR NEW.scheduled_at IS DISTINCT FROM OLD.scheduled_at
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR NEW.reason IS DISTINCT FROM OLD.reason
    OR NEW.evidence IS DISTINCT FROM OLD.evidence
    OR NEW.odds_decimal IS DISTINCT FROM OLD.odds_decimal
    OR NEW.odds_source IS DISTINCT FROM OLD.odds_source
    OR NEW.odds_captured_at IS DISTINCT FROM OLD.odds_captured_at
    OR NEW.expected_edge IS DISTINCT FROM OLD.expected_edge
    OR NEW.stake_units IS DISTINCT FROM OLD.stake_units
    OR NEW.stake_reason IS DISTINCT FROM OLD.stake_reason THEN
    RAISE EXCEPTION 'Palpites e stakes são imutáveis após o registro.';
  END IF;
  IF OLD.outcome<>'pending' AND
    (NEW.outcome IS DISTINCT FROM OLD.outcome
    OR NEW.actual_winner_team_id IS DISTINCT FROM OLD.actual_winner_team_id
    OR NEW.settled_at IS DISTINCT FROM OLD.settled_at
    OR NEW.profit_units IS DISTINCT FROM OLD.profit_units) THEN
    RAISE EXCEPTION 'Resultado do bot já foi liquidado.';
  END IF;
  IF NEW.outcome='pending' THEN
    IF NEW.actual_winner_team_id IS NOT NULL OR NEW.settled_at IS NOT NULL OR NEW.profit_units IS NOT NULL THEN
      RAISE EXCEPTION 'Palpite pendente não pode ter liquidação.';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.outcome <> 'pending' OR NEW.settled_at IS NULL THEN
    RAISE EXCEPTION 'Transição de resultado inválida.';
  END IF;
  IF NEW.outcome='void' THEN
    IF NEW.profit_units<>0 THEN RAISE EXCEPTION 'Partida anulada deve render 0u.'; END IF;
  ELSIF NEW.outcome IN ('won','lost') THEN
    IF NEW.actual_winner_team_id IS NULL THEN RAISE EXCEPTION 'Sem vencedor verificado.'; END IF;
    IF (NEW.outcome='won') IS DISTINCT FROM
      (NEW.actual_winner_team_id=NEW.predicted_team_id) THEN
      RAISE EXCEPTION 'O resultado não corresponde ao palpite registrado.';
    END IF;
    expected_profit:=CASE WHEN NEW.stake_units=0 THEN 0
      WHEN NEW.outcome='won' THEN ROUND(NEW.stake_units*(NEW.odds_decimal-1),3)
      ELSE -NEW.stake_units END;
    IF NEW.profit_units IS DISTINCT FROM expected_profit THEN
      RAISE EXCEPTION 'Unidades não correspondem ao cálculo da stake e odd pré-jogo.';
    END IF;
  END IF;
  RETURN NEW;
END; $$;

CREATE TRIGGER bot_picks_protect_update BEFORE UPDATE OR DELETE ON public.bot_picks
  FOR EACH ROW EXECUTE FUNCTION public.protect_bot_picks();

-- Correct period summaries (winrate and bankroll use resolved pregame picks;
-- ROI is computed ONLY from settled picks with genuine pre-registered odds).
-- SECURITY INVOKER respects the authenticated user's RLS SELECT policy.
CREATE OR REPLACE FUNCTION public.bot_winrate_metrics(p_since timestamptz DEFAULT NULL)
RETURNS TABLE(
  mode text,total_picks bigint,pending_picks bigint,wins bigint,
  losses bigint,voids bigint,staked_units numeric,net_units numeric,
  average_odds numeric,average_stake numeric,max_drawdown_units numeric
)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
WITH modes(mode) AS (VALUES ('sniper'::text),('analyst'::text),('underdog'::text)),
eligible AS (
  SELECT * FROM public.bot_picks
  WHERE p_since IS NULL OR created_at>=p_since
),
totals AS (
  SELECT e.mode,
    COUNT(*) AS total_picks,
    COUNT(*) FILTER(WHERE e.outcome='pending') AS pending_picks,
    COUNT(*) FILTER(WHERE e.outcome='won') AS wins,
    COUNT(*) FILTER(WHERE e.outcome='lost') AS losses,
    COUNT(*) FILTER(WHERE e.outcome='void') AS voids,
    COALESCE(SUM(e.stake_units) FILTER(WHERE e.outcome IN ('won','lost')),0) AS staked_units,
    COALESCE(SUM(e.profit_units) FILTER(WHERE e.outcome IN ('won','lost')),0) AS net_units,
    AVG(e.odds_decimal) FILTER(WHERE e.outcome IN ('won','lost') AND e.stake_units>0) AS average_odds,
    AVG(e.stake_units) FILTER(WHERE e.outcome IN ('won','lost') AND e.stake_units>0) AS average_stake
  FROM eligible e GROUP BY e.mode
),
equity AS (
  SELECT e.mode,e.id,e.settled_at,
    COALESCE(SUM(COALESCE(e.profit_units,0)) OVER (
      PARTITION BY e.mode ORDER BY e.settled_at,e.id ROWS UNBOUNDED PRECEDING),0) AS running_profit
  FROM eligible e
  WHERE e.outcome IN ('won','lost','void') AND e.settled_at IS NOT NULL
),
highs AS (
  SELECT mode,
    GREATEST(0,MAX(running_profit) OVER (
      PARTITION BY mode ORDER BY settled_at,id ROWS UNBOUNDED PRECEDING)) AS peak,
    running_profit
  FROM equity
),
drawdowns AS (
  SELECT h.mode,COALESCE(MAX(h.peak-h.running_profit),0) AS max_drawdown_units
  FROM highs h GROUP BY h.mode
)
SELECT m.mode,
  COALESCE(t.total_picks,0),COALESCE(t.pending_picks,0),
  COALESCE(t.wins,0),COALESCE(t.losses,0),COALESCE(t.voids,0),
  COALESCE(t.staked_units,0),COALESCE(t.net_units,0),
  t.average_odds,t.average_stake,COALESCE(d.max_drawdown_units,0)
FROM modes m
LEFT JOIN totals t ON t.mode=m.mode
LEFT JOIN drawdowns d ON d.mode=m.mode
ORDER BY CASE m.mode WHEN 'sniper' THEN 1 WHEN 'analyst' THEN 2 ELSE 3 END;
$$;
GRANT EXECUTE ON FUNCTION public.bot_winrate_metrics(timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bot_winrate_metrics(timestamptz) TO service_role;
