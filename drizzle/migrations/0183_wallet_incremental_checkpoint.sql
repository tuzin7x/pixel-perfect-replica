-- Requires 0180_wallet_tracking and PostgreSQL 15+. Collection also requires 0181.
-- The checkpoint has no client policies and leaves all existing policies intact.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.wallet_incremental_checkpoints (
  scope_id text PRIMARY KEY CHECK (length(scope_id) BETWEEN 1 AND 200),
  revision integer NOT NULL DEFAULT -1 CHECK (revision >= -1),
  checkpoint jsonb,
  lease_id uuid,
  lease_until timestamptz NOT NULL DEFAULT '-infinity',
  CHECK ((revision = -1) = (checkpoint IS NULL)),
  CHECK (checkpoint IS NULL OR octet_length(checkpoint::text) <= 3000000)
);
ALTER TABLE public.wallet_incremental_checkpoints ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.wallet_incremental_checkpoints FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.wallet_incremental_checkpoints TO service_role;

-- In a separate, atomic transaction per page, insert using the existing fill
-- fingerprint and read back the exact identities. A trade from the legacy
-- collector is acknowledged by its fingerprint even if its generated ID differs.
CREATE FUNCTION public.wallet_append_incremental_page(p_scope text, p_lease uuid, p_rows jsonb)
RETURNS TABLE(fill_key text, trade_id uuid, wallet_id uuid, received_at timestamptz,
              created_at timestamptz, inserted boolean)
LANGUAGE plpgsql SET search_path = pg_catalog, public
AS $$
DECLARE
  new_ids uuid[];
BEGIN
  PERFORM 1 FROM public.wallet_incremental_checkpoints c
   WHERE c.scope_id = p_scope AND c.lease_id = p_lease AND c.lease_until > clock_timestamp()
   FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'wallet_incremental_lease_lost'; END IF;
  IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'wallet_incremental_page_size';
  END IF;

  INSERT INTO public.wallet_addresses (address, source, first_observed_at, last_activity_at)
  SELECT r.address, 'discovered', min(r.event_at), max(r.event_at)
  FROM jsonb_to_recordset(p_rows) AS r(address text, event_at timestamptz)
  GROUP BY r.address ORDER BY r.address ON CONFLICT DO NOTHING;

  WITH recorded AS (
    INSERT INTO public.wallet_trades (
      wallet_id, transaction_hash, condition_id, token_id, side, outcome_index, outcome,
      size, price, "timestamp", log_index, block_number, fee, received_at,
      observed_latency_ms, metadata
    )
    SELECT a.id, r.transaction_hash, r.condition_id, r.token_id, r.side, r.outcome_index,
      r.outcome, r.size, r.price, r.event_at, r.log_index, r.block_number, r.fee,
      r.observed_at, r.observed_latency_ms, r.metadata
    FROM jsonb_to_recordset(p_rows) AS r(
      fill_key text, address text, transaction_hash text, condition_id text, token_id text,
      side text, outcome_index integer, outcome text, size numeric, price numeric,
      event_at timestamptz, log_index integer, block_number bigint, fee text,
      observed_at timestamptz, observed_latency_ms bigint, metadata jsonb
    )
    JOIN public.wallet_addresses a ON a.address = r.address
    ORDER BY r.fill_key
    ON CONFLICT DO NOTHING
    RETURNING id
  )
  SELECT coalesce(array_agg(recorded.id), ARRAY[]::uuid[]) INTO new_ids FROM recorded;

  WITH activity AS (
    SELECT r.address, max(r.event_at) AS latest
    FROM jsonb_to_recordset(p_rows) AS r(address text, event_at timestamptz)
    GROUP BY r.address
  )
  UPDATE public.wallet_addresses AS a SET last_activity_at = activity.latest
  FROM activity WHERE a.address = activity.address AND a.last_activity_at < activity.latest;

  RETURN QUERY
  SELECT r.fill_key, t.id, t.wallet_id, t.received_at, t.created_at, t.id = ANY(new_ids)
  FROM jsonb_to_recordset(p_rows) AS r(
    fill_key text, address text, transaction_hash text, condition_id text, token_id text,
    side text, outcome_index integer, size numeric, price numeric, event_at timestamptz,
    log_index integer
  )
  JOIN public.wallet_addresses a ON a.address = r.address
  JOIN public.wallet_trades t ON t.wallet_id = a.id
    AND t.transaction_hash = r.transaction_hash AND t.condition_id = r.condition_id
    AND coalesce(t.token_id, '') = coalesce(r.token_id, '') AND t.side = r.side
    AND t.outcome_index = r.outcome_index AND t.size = r.size AND t.price = r.price
    AND t."timestamp" = r.event_at AND coalesce(t.log_index, -1) = coalesce(r.log_index, -1);
END;
$$;
REVOKE ALL ON FUNCTION public.wallet_append_incremental_page(text, uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wallet_append_incremental_page(text, uuid, jsonb) TO service_role;

-- Read-only runtime gate. Recheck effective roles/policies each run. The separate
-- operational review also verifies views, RPCs and realtime on the target.
CREATE FUNCTION public.wallet_incremental_preflight()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $$
  WITH expected(name, has_admin_read) AS (
    VALUES ('wallet_addresses', true), ('wallet_trades', true),
      ('wallet_positions', true), ('wallet_analytics', true), ('match_market_links', true),
      ('trade_anomalies', true), ('match_anomaly_scores', true),
      ('wallet_activity_timeline', true), ('wallet_sync_runs', false),
      ('wallet_incremental_checkpoints', false)
  ), client_roles AS (
    SELECT oid, rolsuper, rolbypassrls FROM pg_roles WHERE rolname IN ('anon', 'authenticated')
  ), relations AS (
    SELECT e.name, e.has_admin_read, c.oid, c.relrowsecurity, c.relowner
    FROM expected e LEFT JOIN pg_class c
      ON c.relnamespace = 'public'::regnamespace AND c.relname = e.name AND c.relkind = 'r'
  ), canonical_reads AS (
    SELECT p.oid, p.polrelid FROM pg_policy p
    JOIN relations r ON r.oid = p.polrelid AND r.has_admin_read
    WHERE p.polname = 'wallet_signed_in_read' AND p.polcmd = 'r' AND p.polpermissive
      AND p.polroles = ARRAY['authenticated'::regrole::oid]
      AND regexp_replace(pg_get_expr(p.polqual, p.polrelid), '[[:space:]]+', ' ', 'g')
        = '( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)'
  )
  SELECT jsonb_build_object(
    'privateReads',
    has_function_privilege('authenticated', 'public.has_role(uuid,public.app_role)', 'EXECUTE')
    AND NOT EXISTS (
      SELECT 1 FROM relations r
      WHERE r.oid IS NULL OR NOT r.relrowsecurity
        OR (r.has_admin_read AND NOT EXISTS (
          SELECT 1 FROM canonical_reads c WHERE c.polrelid = r.oid
        ))
    )
    AND NOT EXISTS (
      SELECT 1 FROM client_roles c
      WHERE c.rolsuper OR c.rolbypassrls
        OR pg_has_role(c.oid, 'service_role'::regrole::oid, 'MEMBER')
        OR EXISTS (SELECT 1 FROM relations r WHERE pg_has_role(c.oid, r.relowner, 'MEMBER'))
        OR has_function_privilege(c.oid, 'public.wallet_append_incremental_page(text,uuid,jsonb)', 'EXECUTE')
        OR has_function_privilege(c.oid, 'public.wallet_incremental_preflight()', 'EXECUTE')
    )
    AND NOT EXISTS (
      SELECT 1 FROM pg_policy p
      JOIN relations r ON r.oid = p.polrelid
      CROSS JOIN LATERAL unnest(p.polroles) AS policy_role(role_id)
      CROSS JOIN client_roles c
      WHERE p.polpermissive AND NOT EXISTS (SELECT 1 FROM canonical_reads x WHERE x.oid = p.oid)
        AND CASE WHEN policy_role.role_id = 0 THEN true
                 ELSE pg_has_role(c.oid, policy_role.role_id, 'MEMBER') END
    ),
    'storage',
    current_user = 'service_role' AND current_setting('server_version_num')::int >= 150000
    AND has_function_privilege(current_user, 'public.wallet_append_incremental_page(text,uuid,jsonb)', 'EXECUTE')
    AND NOT EXISTS (
      SELECT 1 FROM (VALUES
        ('wallet_incremental_checkpoints', 'SELECT'), ('wallet_incremental_checkpoints', 'INSERT'),
        ('wallet_incremental_checkpoints', 'UPDATE'), ('wallet_addresses', 'SELECT'),
        ('wallet_addresses', 'INSERT'), ('wallet_addresses', 'UPDATE'),
        ('wallet_trades', 'SELECT'), ('wallet_trades', 'INSERT'),
        ('wallet_sync_runs', 'SELECT'), ('wallet_sync_runs', 'INSERT'), ('wallet_sync_runs', 'UPDATE'),
        ('trade_anomalies', 'SELECT'), ('trade_anomalies', 'INSERT'),
        ('wallet_activity_timeline', 'INSERT')
      ) AS need(name, privilege)
      LEFT JOIN relations r ON r.name = need.name
      WHERE r.oid IS NULL OR NOT has_table_privilege(current_user, r.oid, need.privilege)
    )
    AND EXISTS (
      SELECT 1 FROM pg_index i
      WHERE i.indexrelid = to_regclass('public.wallet_addresses_address_key')
        AND i.indrelid = to_regclass('public.wallet_addresses')
        AND i.indisunique AND i.indisready AND i.indisvalid
        AND i.indpred IS NULL AND i.indnatts = 1 AND pg_get_indexdef(i.indexrelid, 1, false) = 'address'
    )
    AND EXISTS (
      SELECT 1 FROM pg_index i
      WHERE i.indexrelid = to_regclass('public.wallet_trades_unique_idx')
        AND i.indrelid = to_regclass('public.wallet_trades')
        AND i.indisunique AND i.indnullsnotdistinct AND i.indisready AND i.indisvalid
        AND i.indpred IS NULL AND i.indnatts = 10
        AND ARRAY(
          SELECT pg_get_indexdef(i.indexrelid, n, false) FROM generate_series(1, 10) AS s(n)
        ) = ARRAY[
          'transaction_hash', 'condition_id', 'wallet_id', 'COALESCE(token_id, ''''::text)',
          'side', 'outcome_index', 'size', 'price', '"timestamp"', 'COALESCE(log_index, ''-1''::integer)'
        ]
    )
  );
$$;
REVOKE ALL ON FUNCTION public.wallet_incremental_preflight() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wallet_incremental_preflight() TO service_role;

COMMIT;
NOTIFY pgrst, 'reload schema';
