-- Execute no editor SQL vinculado ao backend Live identificado no painel.
-- Diagnóstico de catálogo para antes e depois das migrações. Não lê linhas da aplicação.
BEGIN TRANSACTION READ ONLY;

SELECT current_database() AS database_name, current_setting('server_version') AS postgres_version,
       current_setting('transaction_read_only') AS read_only,
       to_regclass('drizzle.__drizzle_migrations') AS drizzle_history,
       to_regclass('supabase_migrations.schema_migrations') AS supabase_history,
       to_regprocedure('public.has_role(uuid,public.app_role)') AS role_function,
       to_regprocedure('auth.uid()') AS uid_function,
       EXISTS (SELECT 1 FROM pg_enum WHERE enumtypid = to_regtype('public.app_role')
               AND enumlabel = 'admin') AS admin_enum_exists;

-- Existência, RLS, proprietários, políticas e papéis que podem receber cada política.
WITH expected(name) AS (
  VALUES ('wallet_addresses'), ('wallet_trades'), ('wallet_positions'), ('wallet_analytics'),
         ('match_market_links'), ('trade_anomalies'), ('match_anomaly_scores'),
         ('wallet_activity_timeline'), ('wallet_sync_runs')
)
SELECT e.name, c.oid IS NOT NULL AS present, c.relrowsecurity AS rls_enabled,
       c.relforcerowsecurity AS rls_forced, pg_get_userbyid(c.relowner) AS owner,
       p.polname AS policy_name, p.polpermissive AS permissive,
       CASE p.polcmd WHEN 'r' THEN 'SELECT' WHEN '*' THEN 'ALL' WHEN 'a' THEN 'INSERT'
                     WHEN 'w' THEN 'UPDATE' WHEN 'd' THEN 'DELETE' END AS command,
       a.policy_roles, a.applies_to_anon, a.applies_to_authenticated,
       pg_get_expr(p.polqual, p.polrelid) AS using_expression,
       pg_get_expr(p.polwithcheck, p.polrelid) AS check_expression
FROM expected AS e
LEFT JOIN pg_class AS c ON c.oid = to_regclass(format('public.%I', e.name))
LEFT JOIN pg_policy AS p ON p.polrelid = c.oid
LEFT JOIN LATERAL (
  SELECT array_agg(CASE WHEN x.oid = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(x.oid) END) AS policy_roles,
         bool_or(CASE WHEN x.oid = 0 THEN true
                      ELSE pg_has_role('anon', x.oid, 'USAGE') END) AS applies_to_anon,
         bool_or(CASE WHEN x.oid = 0 THEN true
                      ELSE pg_has_role('authenticated', x.oid, 'USAGE') END) AS applies_to_authenticated
  FROM unnest(p.polroles) AS x(oid)
) AS a ON p.oid IS NOT NULL
ORDER BY e.name, p.polname;

-- Papéis diretos e indiretos. Revisar vínculos a donos, superusuários e BYPASSRLS.
SELECT actor.rolname AS actor, granted.rolname AS reachable_role,
       granted.rolsuper AS superuser, granted.rolbypassrls AS bypass_rls,
       pg_has_role(actor.oid, granted.oid, 'USAGE') AS inherited_without_set_role,
       EXISTS (
         SELECT 1 FROM pg_class c
         WHERE c.relnamespace = 'public'::regnamespace AND c.relowner = granted.oid
           AND c.relname IN ('wallet_addresses', 'wallet_trades', 'wallet_positions',
              'wallet_analytics', 'match_market_links', 'trade_anomalies',
              'match_anomaly_scores', 'wallet_activity_timeline', 'wallet_sync_runs')
       ) AS owns_terminal_table
FROM pg_roles AS actor
CROSS JOIN pg_roles AS granted
WHERE actor.rolname IN ('anon', 'authenticated', 'service_role')
  AND (actor.oid = granted.oid OR pg_has_role(actor.oid, granted.oid, 'MEMBER'))
ORDER BY actor.rolname, granted.rolname;

-- Grants efetivos, incluindo concessões de SELECT em colunas individuais.
SELECT c.relname AS table_name, r.rolname AS role,
       has_table_privilege(r.oid, c.oid, 'SELECT') AS table_select,
       has_any_column_privilege(r.oid, c.oid, 'SELECT') AS any_column_select,
       has_any_column_privilege(r.oid, c.oid, 'INSERT') AS can_insert,
       has_any_column_privilege(r.oid, c.oid, 'UPDATE') AS can_update,
       has_table_privilege(r.oid, c.oid, 'DELETE') AS can_delete,
       has_table_privilege(r.oid, c.oid, 'TRUNCATE') AS can_truncate
FROM pg_class AS c
CROSS JOIN pg_roles AS r
WHERE c.relnamespace = 'public'::regnamespace
  AND c.relname IN ('wallet_addresses', 'wallet_trades', 'wallet_positions',
      'wallet_analytics', 'match_market_links', 'trade_anomalies',
      'match_anomaly_scores', 'wallet_activity_timeline', 'wallet_sync_runs')
  AND r.rolname IN ('anon', 'authenticated', 'service_role')
ORDER BY c.relname, r.rolname;

SELECT p.oid::regprocedure AS function_signature, p.prosecdef AS security_definer,
       t.typname AS return_type, pg_get_userbyid(p.proowner) AS owner,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute,
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_execute
FROM pg_proc AS p
JOIN pg_type AS t ON t.oid = p.prorettype
WHERE p.oid IN (to_regprocedure('public.has_role(uuid,public.app_role)'),
                to_regprocedure('auth.uid()'))
ORDER BY p.oid::regprocedure::text;

-- Tabelas do Terminal em publicações. Inclusão exige conferir a regra do canal.
SELECT t.pubname, t.tablename, p.pubinsert, p.pubupdate, p.pubdelete, p.pubtruncate
FROM pg_publication_tables AS t
JOIN pg_publication AS p ON p.pubname = t.pubname
WHERE t.schemaname = 'public'
  AND t.tablename IN ('wallet_addresses', 'wallet_trades', 'wallet_positions',
      'wallet_analytics', 'match_market_links', 'trade_anomalies',
      'match_anomaly_scores', 'wallet_activity_timeline', 'wallet_sync_runs')
ORDER BY t.pubname, t.tablename;

-- Views e materialized views dependentes, inclusive por intermédio de outras views.
WITH RECURSIVE relation_paths(source, related) AS (
  SELECT c.oid, c.oid FROM pg_class AS c WHERE c.relnamespace = 'public'::regnamespace
    AND c.relname IN ('wallet_addresses', 'wallet_trades', 'wallet_positions',
        'wallet_analytics', 'match_market_links', 'trade_anomalies',
        'match_anomaly_scores', 'wallet_activity_timeline', 'wallet_sync_runs')
  UNION
  SELECT a.source, w.ev_class
  FROM relation_paths AS a
  JOIN pg_depend AS d ON d.refclassid = 'pg_class'::regclass AND d.refobjid = a.related
                     AND d.classid = 'pg_rewrite'::regclass
  JOIN pg_rewrite AS w ON w.oid = d.objid AND w.ev_class <> a.related
  JOIN pg_class AS v ON v.oid = w.ev_class AND v.relkind IN ('v', 'm')
)
SELECT source::regclass AS source_table, related::regclass AS dependent_view,
       v.relkind AS relation_kind, pg_get_userbyid(v.relowner) AS owner,
       COALESCE('security_invoker=true' = ANY(v.reloptions), false) AS security_invoker,
       r.rolname AS role,
       has_schema_privilege(r.oid, v.relnamespace, 'USAGE') AS schema_usage,
       has_any_column_privilege(r.oid, v.oid, 'SELECT') AS any_column_select
FROM relation_paths
JOIN pg_class AS v ON v.oid = related
CROSS JOIN pg_roles AS r
WHERE related <> source AND r.rolname IN ('anon', 'authenticated')
ORDER BY source_table, dependent_view, role;

-- Funções chamáveis pelo cliente que referenciam as tabelas ou views.
-- A busca usa dependências registradas e nomes literais no corpo da função.
-- Revisar separadamente wrappers indiretos e SQL que monta nomes dinamicamente.
WITH RECURSIVE relations(oid) AS (
  SELECT c.oid FROM pg_class AS c WHERE c.relnamespace = 'public'::regnamespace
    AND c.relname IN ('wallet_addresses', 'wallet_trades', 'wallet_positions',
        'wallet_analytics', 'match_market_links', 'trade_anomalies',
        'match_anomaly_scores', 'wallet_activity_timeline', 'wallet_sync_runs')
  UNION
  SELECT w.ev_class FROM relations AS a
  JOIN pg_depend AS d ON d.refclassid = 'pg_class'::regclass AND d.refobjid = a.oid
                     AND d.classid = 'pg_rewrite'::regclass
  JOIN pg_rewrite AS w ON w.oid = d.objid AND w.ev_class <> a.oid
  JOIN pg_class AS v ON v.oid = w.ev_class AND v.relkind IN ('v', 'm')
)
SELECT DISTINCT n.nspname AS schema_name, p.oid::regprocedure::text AS function_signature,
       p.prosecdef AS security_definer, pg_get_userbyid(p.proowner) AS owner,
       r.rolname AS role, has_schema_privilege(r.oid, n.oid, 'USAGE') AS schema_usage,
       c.oid::regclass::text AS referenced_relation
FROM pg_proc AS p
JOIN pg_namespace AS n ON n.oid = p.pronamespace
CROSS JOIN pg_roles AS r
CROSS JOIN relations AS a
JOIN pg_class AS c ON c.oid = a.oid
WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
  AND p.prokind IN ('f', 'p') AND r.rolname IN ('anon', 'authenticated')
  AND has_function_privilege(r.oid, p.oid, 'EXECUTE')
  AND (
    strpos(lower(p.prosrc), lower(c.relname::text)) > 0 OR EXISTS (
      SELECT 1 FROM pg_depend AS d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid
        AND d.refclassid = 'pg_class'::regclass AND d.refobjid = c.oid
    )
  )
ORDER BY schema_name, function_signature, role, referenced_relation;

-- Pré-requisitos da 0183 e objetos da 0182/0183. Colunas ausentes aparecem como NULL.
WITH expected(relation, column_name) AS (
  VALUES ('wallet_addresses', 'address'), ('wallet_addresses', 'last_activity_at'),
         ('wallet_trades', 'transaction_hash'), ('wallet_trades', 'condition_id'),
         ('wallet_trades', 'token_id'), ('wallet_trades', 'side'), ('wallet_trades', 'log_index'),
         ('wallet_trades', 'received_at'), ('wallet_trades', 'created_at'),
         ('wallet_trades', 'value_usd'), ('wallet_trades', 'metadata'),
         ('wallet_sync_runs', 'metadata'), ('wallet_sync_runs', 'run_completed_at'),
         ('terminal_initial_signals', 'recorded_at'),
         ('wallet_incremental_checkpoints', 'scope_id'), ('wallet_incremental_checkpoints', 'revision'),
         ('wallet_incremental_checkpoints', 'checkpoint'),
         ('wallet_incremental_checkpoints', 'lease_id'), ('wallet_incremental_checkpoints', 'lease_until')
)
SELECT e.relation, e.column_name, format_type(a.atttypid, a.atttypmod) AS pg_type,
       a.attnotnull AS required, a.attgenerated AS generated
FROM expected e
LEFT JOIN pg_attribute a ON a.attrelid = to_regclass(format('public.%I', e.relation))
                         AND a.attname = e.column_name AND NOT a.attisdropped
ORDER BY e.relation, e.column_name;

SELECT indexname, indexdef FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN ('wallet_addresses_address_key', 'wallet_trades_unique_idx',
                    'wallet_incremental_checkpoints_pkey', 'terminal_initial_signals_pkey')
ORDER BY indexname;

WITH expected(signature) AS (
  VALUES ('public.wallet_incremental_preflight()'),
         ('public.wallet_append_incremental_page(text,uuid,jsonb)'),
         ('public.guard_terminal_initial_signal()')
)
SELECT e.signature, p.oid IS NOT NULL AS present, p.prosecdef AS security_definer,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute,
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_execute
FROM expected e LEFT JOIN pg_proc p ON p.oid = to_regprocedure(e.signature)
ORDER BY e.signature;

SELECT c.relname, c.relrowsecurity, count(p.oid) AS policies,
       has_table_privilege('anon', c.oid, 'SELECT') AS anon_read,
       has_table_privilege('authenticated', c.oid, 'SELECT') AS authenticated_read,
       has_table_privilege('service_role', c.oid, 'SELECT') AS service_read,
       has_table_privilege('service_role', c.oid, 'INSERT') AS service_insert,
       has_table_privilege('service_role', c.oid, 'UPDATE') AS service_update
FROM pg_class c LEFT JOIN pg_policy p ON p.polrelid = c.oid
WHERE c.oid IN (to_regclass('public.wallet_incremental_checkpoints'),
                to_regclass('public.terminal_initial_signals'))
GROUP BY c.oid, c.relname, c.relrowsecurity ORDER BY c.relname;

ROLLBACK;
