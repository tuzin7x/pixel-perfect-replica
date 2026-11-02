-- Auditable pregame research signals from real CS2 Gamma series markets.
-- Separate from paid/virtual stake ledger: no invented executable odds or ROI.
CREATE TABLE IF NOT EXISTS public.bot_catalog_signals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  market_id text NOT NULL,
  event_id text NOT NULL,
  mode text NOT NULL CHECK (mode IN ('sniper','analyst','underdog')),
  team1_name text NOT NULL,
  team2_name text NOT NULL,
  team1_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
  team2_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
  picked_team_id uuid REFERENCES public.teams(id) ON DELETE RESTRICT,
  scheduled_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  form_index numeric(7,6) CHECK (form_index > 0 AND form_index < 1),
  reason text NOT NULL,
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  source text NOT NULL DEFAULT 'pandascore_real_history',
  outcome text NOT NULL DEFAULT 'pending'
    CHECK (outcome IN ('pending','won','lost','void','abstained')),
  settled_at timestamptz,
  winner_team_id uuid REFERENCES public.teams(id) ON DELETE RESTRICT,
  matched_result_id uuid REFERENCES public.matches(id) ON DELETE RESTRICT,
  CONSTRAINT bot_catalog_unique_market_mode UNIQUE(market_id,mode),
  CONSTRAINT bot_catalog_real_teams CHECK (team1_id <> team2_id),
  CONSTRAINT bot_catalog_before_start CHECK (recorded_at < scheduled_at),
  CONSTRAINT bot_catalog_valid_side CHECK (
    picked_team_id IS NULL OR picked_team_id=team1_id OR picked_team_id=team2_id),
  CONSTRAINT bot_catalog_no_pick_outcome CHECK (
    (picked_team_id IS NULL AND outcome='abstained')
    OR (picked_team_id IS NOT NULL AND outcome<>'abstained')),
  CONSTRAINT bot_catalog_result_consistency CHECK (
    ((outcome='pending' OR outcome='abstained') AND settled_at IS NULL AND winner_team_id IS NULL)
    OR (outcome='void' AND settled_at IS NOT NULL)
    OR (outcome IN ('won','lost') AND settled_at IS NOT NULL
        AND matched_result_id IS NOT NULL
        AND winner_team_id IS NOT NULL
        AND ((outcome='won')=(winner_team_id=picked_team_id)))
  )
);
CREATE INDEX IF NOT EXISTS bot_catalog_signals_history_idx
  ON public.bot_catalog_signals(mode,recorded_at DESC);
CREATE INDEX IF NOT EXISTS bot_catalog_signals_pending_idx
  ON public.bot_catalog_signals(scheduled_at) WHERE outcome='pending';
ALTER TABLE public.bot_catalog_signals ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.bot_catalog_signals TO authenticated;
GRANT ALL ON public.bot_catalog_signals TO service_role;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public'
      AND tablename='bot_catalog_signals' AND policyname='Read audited CS2 research signals') THEN
    CREATE POLICY "Read audited CS2 research signals"
      ON public.bot_catalog_signals FOR SELECT TO authenticated USING(true);
  END IF;
END $$;
CREATE OR REPLACE FUNCTION public.protect_catalog_signals()
RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'Pesquisa histórica não pode ser apagada.';
  END IF;
  IF (to_jsonb(NEW)-'outcome'-'settled_at'-'winner_team_id'-'matched_result_id')
    IS DISTINCT FROM
     (to_jsonb(OLD)-'outcome'-'settled_at'-'winner_team_id'-'matched_result_id')
    THEN RAISE EXCEPTION 'Opinião registrada é imutável.'; END IF;
  IF OLD.outcome<>'pending' THEN
    RAISE EXCEPTION 'Resultado já concluído.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bot_catalog_guard ON public.bot_catalog_signals;
CREATE TRIGGER bot_catalog_guard BEFORE UPDATE OR DELETE ON public.bot_catalog_signals
  FOR EACH ROW EXECUTE FUNCTION public.protect_catalog_signals();
