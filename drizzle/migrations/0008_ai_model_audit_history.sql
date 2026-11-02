-- Keep every model evaluation immutable. A single row per day hid later
-- evaluations, giving administrators an inaccurate promotion timeline.
ALTER TABLE public.enriched_model_audits
  DROP CONSTRAINT IF EXISTS enriched_model_audits_version_evaluated_on_key;
ALTER TABLE public.enriched_model_audits
  ADD COLUMN IF NOT EXISTS form_baseline_brier numeric,
  ADD COLUMN IF NOT EXISTS form_improvement_lower95 numeric,
  ADD COLUMN IF NOT EXISTS distinct_teams integer CHECK (distinct_teams>=0);
CREATE INDEX IF NOT EXISTS enriched_model_audits_history_idx
  ON public.enriched_model_audits(version,evaluated_at DESC);
-- Existing immutable audit trigger and RLS remain in force.
