-- Draft: 0024_liquipedia_roster_research.sql. Research only; never edits picks/results.
-- Request UUIDs are per-request, independent of job UUIDs. No network in SQL.
BEGIN;
INSERT INTO public.data_sources(id,name,kind,status,description,requires_license,license_note,base_url,capabilities,priority,enabled)
VALUES('liquipedia','Liquipedia Counter-Strike','api','pending_config',
 'Histórico de elencos por revisões oficiais MediaWiki; somente pesquisa administrativa.',false,
 'CC BY-SA 3.0: atribuição + share-alike; API Terms exigem gzip, User-Agent com contato, cache e intervalo mínimo de 2s; sem action=parse.',
 'https://liquipedia.net/counterstrike/api.php',ARRAY['rosters'],90,false)
ON CONFLICT(id) DO NOTHING;

CREATE TABLE public.liquipedia_roster_snapshots(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
 team_page_id bigint NOT NULL CHECK(team_page_id>0),
 page_title text NOT NULL CHECK(length(page_title) BETWEEN 1 AND 255),
 revision_id bigint NOT NULL CHECK(revision_id>0),
 revision_at timestamptz NOT NULL CHECK(revision_at>='2000-01-01'::timestamptz),
 fetched_at timestamptz NOT NULL,
 source_id text NOT NULL DEFAULT 'liquipedia' REFERENCES public.data_sources(id) ON DELETE RESTRICT CHECK(source_id='liquipedia'),
 source_url text NOT NULL CHECK(length(source_url)<=1200 AND source_url ~ '^https://liquipedia[.]net/counterstrike/[^[:space:]]+$'),
 content_hash text NOT NULL CHECK(content_hash ~ '^[a-f0-9]{64}$'),
 payload_hash text NOT NULL CHECK(payload_hash ~ '^[a-f0-9]{64}$'),
 parser_version text NOT NULL CHECK(parser_version ~ '^[A-Za-z0-9._/-]{1,80}$'),
 parse_status text NOT NULL CHECK(parse_status IN('ok','empty','unsupported')),
 entry_count integer NOT NULL CHECK(entry_count BETWEEN 0 AND 300),
 license text NOT NULL DEFAULT 'CC BY-SA 3.0' CHECK(license='CC BY-SA 3.0'),
 license_url text NOT NULL DEFAULT 'https://creativecommons.org/licenses/by-sa/3.0/' CHECK(license_url='https://creativecommons.org/licenses/by-sa/3.0/'),
 attribution text NOT NULL DEFAULT 'Liquipedia contributors — CC BY-SA 3.0. Modificações: extração e normalização; datas ambíguas preservadas sem inferência.'
  CHECK(attribution='Liquipedia contributors — CC BY-SA 3.0. Modificações: extração e normalização; datas ambíguas preservadas sem inferência.'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(team_page_id,revision_id,parser_version),
 CHECK(revision_at<=fetched_at+interval '5 minutes'),
 CHECK((parse_status='ok')=(entry_count>0))
);
CREATE INDEX liquipedia_roster_snapshots_asof ON public.liquipedia_roster_snapshots(team_id,revision_at,fetched_at);
CREATE TABLE public.liquipedia_roster_entries(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 snapshot_id uuid NOT NULL REFERENCES public.liquipedia_roster_snapshots(id) ON DELETE RESTRICT,
 entry_index integer NOT NULL CHECK(entry_index BETWEEN 0 AND 299),
 player_id uuid REFERENCES public.players(id) ON DELETE RESTRICT,
 player_page_id bigint CHECK(player_page_id>0),
 player_title text NOT NULL CHECK(length(player_title) BETWEEN 1 AND 255),
 source_id text NOT NULL DEFAULT 'liquipedia' REFERENCES public.data_sources(id) ON DELETE RESTRICT CHECK(source_id='liquipedia'),
 source_url text NOT NULL CHECK(length(source_url)<=1200 AND source_url ~ '^https://liquipedia[.]net/counterstrike/[^[:space:]]+$'),
 fetched_at timestamptz NOT NULL,
 role text NOT NULL CHECK(length(role) BETWEEN 1 AND 100),
 roster_status text NOT NULL CHECK(length(roster_status) BETWEEN 1 AND 100),
 joined_at date, joined_precision text NOT NULL, joined_raw text NOT NULL CHECK(length(joined_raw)<=1024),
 left_at date, left_precision text NOT NULL, left_raw text NOT NULL CHECK(length(left_raw)<=1024),
 inactive_at date, inactive_precision text NOT NULL, inactive_raw text NOT NULL CHECK(length(inactive_raw)<=1024),
 date_issues text[] NOT NULL DEFAULT '{}' CHECK(cardinality(date_issues)<=12 AND array_position(date_issues,NULL) IS NULL),
 UNIQUE(snapshot_id,entry_index),
 CHECK(joined_precision IN('day','month','year','unknown','ambiguous') AND (joined_precision='day')=(joined_at IS NOT NULL)),
 CHECK(left_precision IN('day','month','year','unknown','ambiguous') AND (left_precision='day')=(left_at IS NOT NULL)),
 CHECK(inactive_precision IN('day','month','year','unknown','ambiguous') AND (inactive_precision='day')=(inactive_at IS NOT NULL)),
 CHECK(joined_at IS NULL OR left_at IS NULL OR left_at>=joined_at),
 CHECK((player_page_id IS NULL)=(player_id IS NULL))
);
CREATE TABLE public.liquipedia_roster_cache(
 team_page_id bigint PRIMARY KEY CHECK(team_page_id>0),
 team_id uuid NOT NULL UNIQUE REFERENCES public.teams(id) ON DELETE RESTRICT,
 snapshot_id uuid NOT NULL REFERENCES public.liquipedia_roster_snapshots(id) ON DELETE RESTRICT,
 last_checked_at timestamptz NOT NULL,
 next_fetch_at timestamptz NOT NULL CHECK(next_fetch_at>=last_checked_at)
);
CREATE TABLE public.liquipedia_roster_control(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 job_token uuid, job_lease_until timestamptz, log_id uuid REFERENCES public.data_sync_logs(id) ON DELETE RESTRICT,
 api_token uuid, api_lease_until timestamptz,
 next_request_at timestamptz NOT NULL DEFAULT '-infinity'::timestamptz,
 CHECK((job_token IS NULL)=(job_lease_until IS NULL) AND (job_token IS NULL)=(log_id IS NULL)),
 CHECK((api_token IS NULL)=(api_lease_until IS NULL))
);
INSERT INTO public.liquipedia_roster_control(singleton) VALUES(true);
-- A canonical page has one local entity and a local entity one canonical page.
CREATE UNIQUE INDEX liquipedia_one_page_per_entity ON public.external_ids(source_id,entity_type,entity_id) WHERE source_id='liquipedia';

DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['liquipedia_roster_snapshots','liquipedia_roster_entries','liquipedia_roster_cache','liquipedia_roster_control'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',t);
  EXECUTE format('GRANT ALL ON public.%I TO service_role',t);
  IF t<>'liquipedia_roster_control' THEN
   EXECUTE format('GRANT SELECT ON public.%I TO authenticated',t);
   EXECUTE format('CREATE POLICY "Admins read Liquipedia research" ON public.%I FOR SELECT TO authenticated USING(public.has_role(auth.uid(),''admin''))',t);
  END IF;
 END LOOP;
 FOREACH t IN ARRAY ARRAY['liquipedia_roster_snapshots','liquipedia_roster_entries'] LOOP
  EXECUTE format('CREATE TRIGGER liquipedia_immutable BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.reject_enrichment_changes()',t);
 END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.start_liquipedia_roster_job(p_triggered_by uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.liquipedia_roster_control%ROWTYPE; v_now timestamptz; v_token uuid; v_log uuid;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Backend only'; END IF;
 SELECT * INTO STRICT c FROM public.liquipedia_roster_control WHERE singleton FOR UPDATE;
 v_now:=clock_timestamp();
 IF c.job_token IS NOT NULL AND c.job_lease_until>v_now THEN
  RETURN jsonb_build_object('acquired',false,'token',NULL,'log_id',NULL);
 END IF;
 IF c.log_id IS NOT NULL THEN
  UPDATE public.data_sync_logs SET status='error',finished_at=v_now,error_message='Liquipedia job lease expired.'
   WHERE id=c.log_id AND status='running';
 END IF;
 v_token:=gen_random_uuid();
 INSERT INTO public.data_sync_logs(source_id,job_type,status,started_at,triggered_by)
 VALUES('liquipedia','liquipedia_roster_research','running',v_now,p_triggered_by) RETURNING id INTO v_log;
 UPDATE public.liquipedia_roster_control SET job_token=v_token,job_lease_until=v_now+interval '60 seconds',log_id=v_log WHERE singleton;
 RETURN jsonb_build_object('acquired',true,'token',v_token,'log_id',v_log);
END $$;

CREATE OR REPLACE FUNCTION public.finish_liquipedia_roster_job(p_token uuid,p_status text,p_details jsonb,p_error text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.liquipedia_roster_control%ROWTYPE; v_now timestamptz; v_status text; v_resolved integer; v_error text;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Backend only'; END IF;
 IF p_status IS NULL OR p_status NOT IN('success','partial','error') OR jsonb_typeof(p_details) IS DISTINCT FROM 'object'
  OR octet_length(p_details::text)>65536 OR length(coalesce(p_error,''))>1000 THEN RAISE EXCEPTION 'Invalid job result'; END IF;
 v_resolved:=coalesce((p_details->>'resolvedEntriesStored')::integer,0);
 IF v_resolved<0 THEN RAISE EXCEPTION 'Invalid resolved entry count'; END IF;
 SELECT * INTO STRICT c FROM public.liquipedia_roster_control WHERE singleton FOR UPDATE;
 IF p_token IS NULL OR c.job_token IS DISTINCT FROM p_token THEN RETURN jsonb_build_object('finished',false); END IF;
 v_now:=clock_timestamp(); v_status:=CASE WHEN c.job_lease_until<=v_now THEN 'error' ELSE p_status END;
 v_error:=CASE WHEN c.job_lease_until<=v_now THEN 'Liquipedia job lease expired.' ELSE p_error END;
 UPDATE public.data_sync_logs SET status=v_status::public.sync_status,finished_at=v_now,details=p_details,
  error_message=v_error
 WHERE id=c.log_id AND source_id='liquipedia' AND status='running';
 -- Source health and its audit outcome commit together. HTTP 200, empty
 -- pages or unresolved titles alone never establish usable roster coverage.
 IF v_status<>'error' AND v_resolved>0 THEN
  UPDATE public.data_sources SET status='connected',last_sync_at=v_now,last_error=v_error WHERE id='liquipedia';
 ELSE
  UPDATE public.data_sources SET last_error=v_error WHERE id='liquipedia';
 END IF;
 UPDATE public.liquipedia_roster_control SET job_token=NULL,job_lease_until=NULL,log_id=NULL WHERE singleton;
 -- API gate is independent: finishing a job never clears an in-flight request or cooldown.
 RETURN jsonb_build_object('finished',true,'status',v_status);
END $$;

CREATE OR REPLACE FUNCTION public.acquire_liquipedia_request(p_token uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.liquipedia_roster_control%ROWTYPE; v_now timestamptz; v_ready timestamptz;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Backend only'; END IF;
 IF p_token IS NULL THEN RAISE EXCEPTION 'Request token required'; END IF;
 SELECT * INTO STRICT c FROM public.liquipedia_roster_control WHERE singleton FOR UPDATE;
 -- An abandoned request keeps its 30s reservation plus a 2s safety tail.
 -- A real release clears api_lease_until and uses only response-time cooldown.
 v_now:=clock_timestamp(); v_ready:=greatest(c.next_request_at,
  CASE WHEN c.api_token IS NOT NULL THEN c.api_lease_until+interval '2 seconds' ELSE '-infinity'::timestamptz END);
 IF v_ready>v_now THEN RETURN jsonb_build_object('allowed',false,'wait_ms',
  CASE WHEN v_ready='infinity'::timestamptz THEN 2147483647000::bigint ELSE ceil(extract(epoch FROM(v_ready-v_now))*1000)::bigint END,
  'manual_review',v_ready='infinity'::timestamptz); END IF;
 UPDATE public.liquipedia_roster_control SET api_token=p_token,api_lease_until=v_now+interval '30 seconds' WHERE singleton;
 RETURN jsonb_build_object('allowed',true,'wait_ms',0);
END $$;

CREATE OR REPLACE FUNCTION public.release_liquipedia_request(p_token uuid,p_backoff_seconds integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.liquipedia_roster_control%ROWTYPE; v_now timestamptz; v_delay integer;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Backend only'; END IF;
 IF coalesce(p_backoff_seconds,0)<0 THEN RAISE EXCEPTION 'Invalid request cooldown'; END IF;
 SELECT * INTO STRICT c FROM public.liquipedia_roster_control WHERE singleton FOR UPDATE;
 IF p_token IS NULL OR c.api_token IS DISTINCT FROM p_token THEN RETURN jsonb_build_object('released',false); END IF;
 v_now:=clock_timestamp(); v_delay:=greatest(2,coalesce(p_backoff_seconds,0));
 UPDATE public.liquipedia_roster_control SET api_token=NULL,api_lease_until=NULL,
  next_request_at=greatest(next_request_at,
   CASE WHEN v_delay=2147483647 THEN 'infinity'::timestamptz ELSE v_now+make_interval(secs=>v_delay) END) WHERE singleton;
 RETURN jsonb_build_object('released',true);
END $$;

CREATE OR REPLACE FUNCTION public.store_liquipedia_roster_snapshot(p_job_token uuid,p_team_id uuid,p_snapshot jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.liquipedia_roster_control%ROWTYPE; v_now timestamptz; v_page bigint; v_revision bigint;
 v_snapshot uuid; v_prior public.liquipedia_roster_snapshots%ROWTYPE; v_payload_hash text; v_entries jsonb;
 v_entry jsonb; v_player_page bigint; v_player uuid; v_existing uuid; v_slug text; v_date text; v_precision text; k text;
 v_players_created integer:=0; v_unmapped integer; v_inserted integer:=0;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Backend only'; END IF;
 SELECT * INTO STRICT c FROM public.liquipedia_roster_control WHERE singleton FOR UPDATE;
 v_now:=clock_timestamp();
 IF p_job_token IS NULL OR c.job_token IS DISTINCT FROM p_job_token OR c.job_lease_until IS NULL OR c.job_lease_until<=v_now THEN RAISE EXCEPTION 'Job lease unavailable'; END IF;
 IF jsonb_typeof(p_snapshot) IS DISTINCT FROM 'object' OR octet_length(p_snapshot::text)>1048576
  OR coalesce(p_snapshot->>'team_page_id','')!~'^[0-9]{1,18}$'
  OR coalesce(p_snapshot->>'revision_id','')!~'^[0-9]{1,18}$' THEN RAISE EXCEPTION 'Invalid snapshot'; END IF;
 v_page:=(p_snapshot->>'team_page_id')::bigint; v_revision:=(p_snapshot->>'revision_id')::bigint;
 IF p_snapshot->>'source_url' IS DISTINCT FROM
  'https://liquipedia.net/counterstrike/index.php?curid='||v_page::text||'&oldid='||v_revision::text
 THEN RAISE EXCEPTION 'Pinned canonical Liquipedia revision URL required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.external_ids x JOIN public.teams t ON t.id=x.entity_id
  WHERE x.source_id='liquipedia' AND x.entity_type='team' AND x.external_id=v_page::text AND t.id=p_team_id)
 THEN RAISE EXCEPTION 'Explicit Liquipedia team mapping required'; END IF;
 v_entries:=p_snapshot->'entries';
 IF jsonb_typeof(v_entries) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Entry array required'; END IF;
 IF jsonb_array_length(v_entries)>300 THEN RAISE EXCEPTION 'Too many entries'; END IF;
 IF p_snapshot->>'fetched_at' IS NULL OR p_snapshot->>'revision_at' IS NULL
  OR (p_snapshot->>'fetched_at')::timestamptz>v_now+interval '5 minutes'
  OR (p_snapshot->>'fetched_at')::timestamptz<'2000-01-01'::timestamptz
  OR (p_snapshot->>'revision_at')::timestamptz>(p_snapshot->>'fetched_at')::timestamptz+interval '5 minutes'
  THEN RAISE EXCEPTION 'Invalid fetch/revision timestamp'; END IF;
 -- Content is hashed by the trusted server; normalized fields are independently hashed here.
 -- Refreshing fetched_at alone must not mutate or invalidate the immutable revision.
 v_payload_hash:=encode(sha256(convert_to((p_snapshot-'fetched_at')::text,'UTF8')),'hex');
 SELECT * INTO v_prior FROM public.liquipedia_roster_snapshots
  WHERE team_page_id=v_page AND revision_id=v_revision AND parser_version=p_snapshot->>'parser_version';
 IF FOUND THEN
  IF v_prior.team_id IS DISTINCT FROM p_team_id OR v_prior.content_hash IS DISTINCT FROM p_snapshot->>'content_hash'
   OR v_prior.payload_hash IS DISTINCT FROM v_payload_hash THEN RAISE EXCEPTION 'Revision content mismatch'; END IF;
  v_snapshot:=v_prior.id;
 ELSE
  v_inserted:=jsonb_array_length(v_entries);
  INSERT INTO public.liquipedia_roster_snapshots(team_id,team_page_id,page_title,revision_id,revision_at,fetched_at,source_url,content_hash,payload_hash,parser_version,parse_status,entry_count)
  VALUES(p_team_id,v_page,p_snapshot->>'page_title',v_revision,(p_snapshot->>'revision_at')::timestamptz,
   (p_snapshot->>'fetched_at')::timestamptz,p_snapshot->>'source_url',p_snapshot->>'content_hash',v_payload_hash,
   p_snapshot->>'parser_version',p_snapshot->>'parse_status',jsonb_array_length(v_entries)) RETURNING id INTO v_snapshot;
  FOR v_entry IN SELECT value FROM jsonb_array_elements(v_entries) LOOP
   IF jsonb_typeof(v_entry) IS DISTINCT FROM 'object' OR coalesce(v_entry->>'entry_index','')!~'^[0-9]{1,3}$'
    OR jsonb_typeof(v_entry->'date_issues') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid roster entry'; END IF;
   IF jsonb_array_length(v_entry->'date_issues')>12 OR EXISTS(SELECT 1 FROM jsonb_array_elements(v_entry->'date_issues') x
     WHERE jsonb_typeof(x) IS DISTINCT FROM 'string' OR length(x#>>'{}')>160) THEN RAISE EXCEPTION 'Invalid date issues'; END IF;
   FOREACH k IN ARRAY ARRAY['joined','left','inactive'] LOOP
    v_date:=v_entry->>(k||'_at'); v_precision:=v_entry->>(k||'_precision');
    IF v_date IS NOT NULL AND (v_date!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR v_precision IS DISTINCT FROM 'day')
     THEN RAISE EXCEPTION 'Only exact day precision may carry a date'; END IF;
   END LOOP;
   v_player:=NULL; v_player_page:=NULL;
   IF v_entry->>'player_page_id' IS NOT NULL THEN
    IF (v_entry->>'player_page_id')!~'^[0-9]{1,18}$' THEN RAISE EXCEPTION 'Invalid player page ID'; END IF;
    v_player_page:=(v_entry->>'player_page_id')::bigint;
    IF v_player_page<=0 THEN RAISE EXCEPTION 'Invalid player page ID'; END IF;
    SELECT entity_id INTO v_player FROM public.external_ids
     WHERE source_id='liquipedia' AND entity_type='player' AND external_id=v_player_page::text;
    IF v_player IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.players WHERE id=v_player) THEN RAISE EXCEPTION 'Invalid player mapping'; END IF;
    IF v_player IS NULL THEN
     v_slug:='liquipedia-cs-'||v_player_page::text;
     INSERT INTO public.players(slug,nickname,source_id,source_url,fetched_at)
      VALUES(v_slug,v_entry->>'player_title','liquipedia','https://liquipedia.net/counterstrike/index.php?curid='||v_player_page::text,
       (p_snapshot->>'fetched_at')::timestamptz) ON CONFLICT(slug) DO NOTHING RETURNING id INTO v_player;
     IF v_player IS NOT NULL THEN v_players_created:=v_players_created+1; END IF;
     IF v_player IS NULL THEN
      SELECT id INTO v_player FROM public.players WHERE slug=v_slug AND source_id='liquipedia';
      IF v_player IS NULL THEN RAISE EXCEPTION 'Source-native player slug conflict'; END IF;
     END IF;
     INSERT INTO public.external_ids(source_id,entity_type,external_id,entity_id)
      VALUES('liquipedia','player',v_player_page::text,v_player) ON CONFLICT(source_id,entity_type,external_id) DO NOTHING;
     SELECT entity_id INTO v_existing FROM public.external_ids WHERE source_id='liquipedia' AND entity_type='player' AND external_id=v_player_page::text;
     IF v_existing IS DISTINCT FROM v_player THEN RAISE EXCEPTION 'Concurrent player mapping conflict'; END IF;
    END IF;
   END IF;
   INSERT INTO public.liquipedia_roster_entries(snapshot_id,entry_index,player_id,player_page_id,player_title,source_id,source_url,fetched_at,role,roster_status,
    joined_at,joined_precision,joined_raw,left_at,left_precision,left_raw,inactive_at,inactive_precision,inactive_raw,date_issues)
   VALUES(v_snapshot,(v_entry->>'entry_index')::integer,v_player,v_player_page,v_entry->>'player_title',
    'liquipedia',p_snapshot->>'source_url',(p_snapshot->>'fetched_at')::timestamptz,
    coalesce(v_entry->>'role','unknown'),coalesce(v_entry->>'roster_status','unknown'),
    (v_entry->>'joined_at')::date,v_entry->>'joined_precision',coalesce(v_entry->>'joined_raw',''),
    (v_entry->>'left_at')::date,v_entry->>'left_precision',coalesce(v_entry->>'left_raw',''),
    (v_entry->>'inactive_at')::date,v_entry->>'inactive_precision',coalesce(v_entry->>'inactive_raw',''),
    ARRAY(SELECT jsonb_array_elements_text(v_entry->'date_issues')));
  END LOOP;
 END IF;
 IF c.job_lease_until<=clock_timestamp() THEN RAISE EXCEPTION 'Job lease expired during storage'; END IF;
 INSERT INTO public.liquipedia_roster_cache(team_page_id,team_id,snapshot_id,last_checked_at,next_fetch_at)
 VALUES(v_page,p_team_id,v_snapshot,clock_timestamp(),clock_timestamp()+
  CASE WHEN p_snapshot->>'parse_status'='unsupported' THEN interval '6 hours' ELSE interval '24 hours' END)
 ON CONFLICT(team_page_id) DO UPDATE SET snapshot_id=EXCLUDED.snapshot_id,
  last_checked_at=EXCLUDED.last_checked_at,next_fetch_at=EXCLUDED.next_fetch_at
 WHERE public.liquipedia_roster_cache.team_id=EXCLUDED.team_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Cache team identity conflict'; END IF;
 SELECT count(*) INTO v_unmapped FROM public.liquipedia_roster_entries WHERE snapshot_id=v_snapshot AND player_page_id IS NULL;
 RETURN jsonb_build_object('snapshot_id',v_snapshot,'entries_inserted',v_inserted,'players_created',v_players_created,
  'unmapped_players',v_unmapped,'duplicate',v_prior.id IS NOT NULL);
END $$;

-- Explicit manual identity review: link and its evidence log commit together.
CREATE OR REPLACE FUNCTION public.bind_liquipedia_team(p_team_id uuid,p_page_id text,p_triggered_by uuid,p_review jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_map record; v_exists boolean:=false; v_link uuid; v_revision text; v_url text; v_fetched timestamptz;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Backend only'; END IF;
 IF p_triggered_by IS NULL OR NOT public.has_role(p_triggered_by,'admin') THEN RAISE EXCEPTION 'Administrator review required'; END IF;
 IF p_page_id IS NULL OR p_page_id!~'^[1-9][0-9]{0,17}$' OR
  NOT EXISTS(SELECT 1 FROM public.teams WHERE id=p_team_id) THEN RAISE EXCEPTION 'Invalid team identity'; END IF;
 IF jsonb_typeof(p_review) IS DISTINCT FROM 'object' OR octet_length(p_review::text)>16384
  OR coalesce(length(p_review->>'page_title'),0) NOT BETWEEN 1 AND 255
  OR coalesce(p_review->>'revision_id','')!~'^[1-9][0-9]{0,17}$'
  OR coalesce(p_review->>'content_hash','')!~'^[a-f0-9]{64}$'
  OR p_review->>'fetched_at' IS NULL THEN RAISE EXCEPTION 'Invalid identity review proof'; END IF;
 v_revision:=p_review->>'revision_id';
 v_url:='https://liquipedia.net/counterstrike/index.php?curid='||p_page_id||'&oldid='||v_revision;
 IF p_review->>'source_url' IS DISTINCT FROM v_url THEN RAISE EXCEPTION 'Pinned canonical Liquipedia revision URL required'; END IF;
 v_fetched:=(p_review->>'fetched_at')::timestamptz;
 IF v_fetched<'2000-01-01'::timestamptz OR v_fetched>clock_timestamp()+interval '5 minutes' THEN RAISE EXCEPTION 'Invalid review fetch timestamp'; END IF;
 FOR v_map IN SELECT entity_id,external_id FROM public.external_ids
  WHERE source_id='liquipedia' AND entity_type='team' AND (entity_id=p_team_id OR external_id=p_page_id)
  ORDER BY id FOR SHARE LOOP
  IF v_map.entity_id IS DISTINCT FROM p_team_id OR v_map.external_id IS DISTINCT FROM p_page_id THEN RAISE EXCEPTION 'Conflicting Liquipedia team mapping'; END IF;
  v_exists:=true;
 END LOOP;
 IF v_exists THEN RETURN jsonb_build_object('linked',true,'existing',true); END IF;
 INSERT INTO public.external_ids(source_id,entity_type,entity_id,external_id)
 VALUES('liquipedia','team',p_team_id,p_page_id) ON CONFLICT DO NOTHING RETURNING id INTO v_link;
 IF v_link IS NULL THEN
  -- Another reviewer may have won the unique-index race. Never reassign it.
  FOR v_map IN SELECT entity_id,external_id FROM public.external_ids
   WHERE source_id='liquipedia' AND entity_type='team' AND (entity_id=p_team_id OR external_id=p_page_id)
   ORDER BY id FOR SHARE LOOP
   IF v_map.entity_id IS DISTINCT FROM p_team_id OR v_map.external_id IS DISTINCT FROM p_page_id THEN RAISE EXCEPTION 'Conflicting Liquipedia team mapping'; END IF;
   v_exists:=true;
  END LOOP;
  IF v_exists THEN RETURN jsonb_build_object('linked',true,'existing',true); END IF;
  RAISE EXCEPTION 'Liquipedia identity binding unavailable';
 END IF;
 INSERT INTO public.data_sync_logs(source_id,job_type,status,started_at,finished_at,items_fetched,items_upserted,triggered_by,details)
 VALUES('liquipedia','liquipedia_team_identity_review','success',clock_timestamp(),clock_timestamp(),1,1,p_triggered_by,
  jsonb_build_object('team_id',p_team_id,'team_page_id',p_page_id,'identityConfirmed',true,'review',
   jsonb_build_object('page_title',p_review->>'page_title','revision_id',v_revision,'source_url',v_url,
    'fetched_at',v_fetched,'content_hash',p_review->>'content_hash')));
 RETURN jsonb_build_object('linked',true,'existing',false);
END $$;

REVOKE ALL ON FUNCTION public.bind_liquipedia_team(uuid,text,uuid,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.start_liquipedia_roster_job(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.finish_liquipedia_roster_job(uuid,text,jsonb,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.acquire_liquipedia_request(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.release_liquipedia_request(uuid,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.store_liquipedia_roster_snapshot(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.start_liquipedia_roster_job(uuid),public.finish_liquipedia_roster_job(uuid,text,jsonb,text),
 public.acquire_liquipedia_request(uuid),public.release_liquipedia_request(uuid,integer),
 public.store_liquipedia_roster_snapshot(uuid,uuid,jsonb),public.bind_liquipedia_team(uuid,text,uuid,jsonb) TO service_role;
COMMIT;
