-- Kickoff history (integrations review 2026-11-09): every change of matches.scheduled_at
-- seen in a PandaScore write (schedule upsert or live refresh) is appended here with the
-- old and new time, the old and new status and the server time it was observed.
-- Internal plumbing: admin-only read, service role writes, append-only (no update or
-- delete), observed_at stamped by the server clock.
CREATE TABLE IF NOT EXISTS public.fixture_schedule_changes (
  id bigserial PRIMARY KEY,
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  old_scheduled_at timestamptz,
  new_scheduled_at timestamptz,
  old_status public.match_status,
  status public.match_status NOT NULL,
  source text NOT NULL DEFAULT 'pandascore',
  observed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fixture_schedule_changes_changed CHECK (old_scheduled_at IS DISTINCT FROM new_scheduled_at),
  CONSTRAINT fixture_schedule_changes_source CHECK (source IN ('pandascore'))
);
CREATE INDEX IF NOT EXISTS fixture_schedule_changes_match ON public.fixture_schedule_changes (match_id, observed_at DESC);
CREATE INDEX IF NOT EXISTS fixture_schedule_changes_observed ON public.fixture_schedule_changes (observed_at DESC);
REVOKE ALL ON public.fixture_schedule_changes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.fixture_schedule_changes TO authenticated;
GRANT ALL ON public.fixture_schedule_changes TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.fixture_schedule_changes_id_seq TO service_role;
ALTER TABLE public.fixture_schedule_changes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read schedule changes" ON public.fixture_schedule_changes;
CREATE POLICY "Admins read schedule changes" ON public.fixture_schedule_changes FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE OR REPLACE FUNCTION public.guard_fixture_schedule_change()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'schedule_change_immutable' USING ERRCODE = 'check_violation'; END IF;
  NEW.observed_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS fixture_schedule_changes_guard ON public.fixture_schedule_changes;
CREATE TRIGGER fixture_schedule_changes_guard BEFORE INSERT OR UPDATE OR DELETE ON public.fixture_schedule_changes
  FOR EACH ROW EXECUTE FUNCTION public.guard_fixture_schedule_change();
