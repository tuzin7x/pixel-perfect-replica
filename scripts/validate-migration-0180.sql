-- ============================================================
-- VALIDATION SCRIPT FOR MIGRATION 0180
-- Run in Supabase SQL Editor to validate migration
-- ============================================================

-- 1. VERIFY MATCHES TABLE EXISTS (prerequisite check)
SELECT
  CASE WHEN EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'matches'
      AND column_name = 'id' AND udt_name = 'uuid'
  )
  THEN '✅ PASS: public.matches(id uuid) exists'
  ELSE '❌ FAIL: public.matches table missing'
END as prerequisite_check;

-- 2. CHECK IF WALLET TABLES ALREADY EXIST
SELECT
  CASE WHEN EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'wallet_addresses'
  )
  THEN '⚠️ INFO: wallet tables already exist - migration may have run'
  ELSE '✅ PASS: wallet tables do not exist - migration ready'
END as migration_status;

-- 3. LIST ALL WALLLET TABLES TO VERIFY
SELECT table_name,
       CASE WHEN EXISTS (
         SELECT 1 FROM information_schema.tables
         WHERE table_schema = 'public' AND table_name = t.table_name
       ) THEN 'EXISTS'
       ELSE 'NOT EXISTS' END as status
FROM (VALUES
  ('wallet_addresses'), ('wallet_trades'), ('wallet_positions'),
  ('wallet_analytics'), ('match_market_links'), ('trade_anomalies'),
  ('match_anomaly_scores'), ('wallet_activity_timeline'), ('wallet_sync_runs')
) AS t(table_name)
ORDER BY table_name;

-- 4. VERIFICATION CHECKLIST (run AFTER migration)
-- These checks should return specific results after migration runs
SELECT 'POST-MIGRATION VALIDATION CHECKLIST' as section;

-- 4a. Verify tables exist
SELECT
  '✅ Tables created' as check,
  COUNT(*) as value
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN (
    'wallet_addresses', 'wallet_trades', 'wallet_positions',
    'wallet_analytics', 'match_market_links', 'trade_anomalies',
    'match_anomaly_scores', 'wallet_activity_timeline', 'wallet_sync_runs'
  );

-- 4b. Verify RLS is enabled
SELECT
  '✅ RLS enabled' as check,
  COUNT(*) as value
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN (
    'wallet_addresses', 'wallet_trades', 'wallet_positions',
    'wallet_analytics', 'match_market_links', 'trade_anomalies',
    'match_anomaly_scores', 'wallet_activity_timeline', 'wallet_sync_runs'
  )
  AND rowlevelsecurity = true;

-- 4c. Verify triggers exist
SELECT
  '✅ Triggers created' as check,
  COUNT(*) as value
FROM pg_trigger
WHERE tgrelid IN (
  SELECT oid FROM pg_class WHERE relnamespace = 'public'::regnamespace
    AND relname IN ('wallet_addresses', 'wallet_trades', 'wallet_positions',
                    'wallet_analytics', 'match_market_links', 'trade_anomalies',
                    'match_anomaly_scores', 'wallet_activity_timeline', 'wallet_sync_runs')
)
AND tgisinternal = false;

-- 4d. Verify policies exist
SELECT
  '✅ RLS policies' as check,
  COUNT(*) as value
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN (
    'wallet_addresses', 'wallet_trades', 'wallet_positions',
    'wallet_analytics', 'match_market_links', 'trade_anomalies',
    'match_anomaly_scores', 'wallet_activity_timeline', 'wallet_sync_runs'
  );

-- 4e. Verify functions exist
SELECT
  '✅ Functions created' as check,
  COUNT(*) as value
FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname IN (
    'wallet_prevent_mutation', 'wallet_prevent_truncate',
    'wallet_guard_update', 'wallet_log_update'
  );

-- 4f. Verify indexes exist
SELECT
  '✅ Indexes created' as check,
  COUNT(*) as value
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN (
    'wallet_addresses', 'wallet_trades', 'wallet_positions',
    'wallet_analytics', 'match_market_links', 'trade_anomalies',
    'match_anomaly_scores', 'wallet_activity_timeline', 'wallet_sync_runs'
  );

-- ============================================================
-- SECURITY VERIFICATION (requires service_role privileges)
-- ============================================================
/*
SELECT
  'Security: Service role ONLY' as check,
  has_table_privilege('service_role', 'wallet_trades', 'INSERT') as can_insert_service_role,
  NOT has_table_privilege('authenticated', 'wallet_trades', 'INSERT') as no_insert_authenticated,
  NOT has_table_privilege('anon', 'wallet_trades', 'INSERT') as no_insert_anon
WHERE
  has_table_privilege('service_role', 'wallet_trades', 'INSERT') = true
  AND has_table_privilege('authenticated', 'wallet_trades', 'INSERT') = false
  AND has_table_privilege('anon', 'wallet_trades', 'INSERT') = false;
*/

-- ============================================================
-- USAGE: Follow these steps to validate migration 0180:
--
-- 1. Run this script BEFORE migration - expect "tabling tables do not exist"
-- 2. Execute migration 0180_wallet_tracking.sql in SQL Editor
-- 3. Run this script AFTER migration - expect all checks to pass
-- 4. Verify no INSERT allowed for anonymous users (via API test)
-- 5. Verify SELECT allowed for authenticated users (via API test)
-- 6. Verify UPDATE allowed only for controlled fields
-- 7. Verify DELETE/TRUNCATE blocked
-- ============================================================