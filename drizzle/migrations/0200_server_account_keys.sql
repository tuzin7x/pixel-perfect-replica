-- 0200 (owner, 2026-11-24): more accounts on the ONE Stockholm robot ("um robô já basta", option 2; the friends agreed
-- their keys live on the owner's server). The browser seals each user's Polymarket key with the robot's public key
-- (RSA-OAEP 3072, SHA-256); this table keeps only that sealed box, which only the robot can open. The site, the
-- database and its readers never see a key. One row per user, replaced or removed by its own user only (server
-- functions with the service role); no client access.
BEGIN;
CREATE TABLE IF NOT EXISTS public.server_account_keys (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  sealed text NOT NULL CHECK (length(sealed) BETWEEN 300 AND 2000),
  robot_key_id text NOT NULL CHECK (robot_key_id ~ '^[0-9a-f]{16}$'),
  funder text NOT NULL CHECK (funder ~ '^0x[0-9a-f]{40}$'),
  signature_type smallint NOT NULL DEFAULT 1 CHECK (signature_type IN (0, 1, 2)),
  source_id text NOT NULL DEFAULT 'user',
  source_url text NOT NULL DEFAULT 'https://polymarket.com',
  fetched_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON TABLE public.server_account_keys FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.server_account_keys TO service_role;
ALTER TABLE public.server_account_keys ENABLE ROW LEVEL SECURITY;
COMMIT;
NOTIFY pgrst, 'reload schema';
