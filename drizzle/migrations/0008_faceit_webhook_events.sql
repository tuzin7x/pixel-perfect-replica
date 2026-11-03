-- FACEIT organizer webhook receipts. Isolated from PandaScore fixtures,
-- predictions, picks, odds and pre-game analyses. Dedupe by event + entity.
CREATE TABLE IF NOT EXISTS public.faceit_webhook_events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 dedupe_key text NOT NULL UNIQUE CHECK(length(dedupe_key) BETWEEN 3 AND 300),
 event text NOT NULL CHECK(event IN ('match_object_created','match_status_ready',
   'match_status_finished','match_status_cancelled','match_status_aborted',
   'match_demo_ready','tournament_object_updated')),
 faceit_event_id text,
 transaction_id text,
 entity_id text NOT NULL CHECK(entity_id ~ '^[a-zA-Z0-9-]{4,100}$'),
 organizer_id text,
 event_timestamp timestamptz,
 received_at timestamptz NOT NULL DEFAULT now(),
 processing_status text NOT NULL DEFAULT 'received' CHECK(processing_status IN
   ('received','recorded','verified','verification_failed','mismatch')),
 linked_match_id uuid REFERENCES public.matches(id) ON DELETE SET NULL,
 verified_result jsonb,
 demo_urls text[],
 demo_processing_authorized boolean NOT NULL DEFAULT false,
 verified_at timestamptz,
 error_code text,
 source_url text,
 fetched_at timestamptz
);
CREATE INDEX IF NOT EXISTS faceit_webhook_events_entity_idx
 ON public.faceit_webhook_events(entity_id,received_at DESC);
GRANT SELECT ON public.faceit_webhook_events TO authenticated;
GRANT ALL ON public.faceit_webhook_events TO service_role;
ALTER TABLE public.faceit_webhook_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read FACEIT webhook events" ON public.faceit_webhook_events
 FOR SELECT TO authenticated USING (public.has_role(auth.uid(),'admin'));