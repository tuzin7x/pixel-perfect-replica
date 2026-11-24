-- Polymarket's new "deposit wallet" accounts sign orders as type 3 (POLY_1271, clob-client-v2 SignatureTypeV2).
-- Widens the allowed account types of the browser vault (0190) and of the robot accounts (0200); no row changes.
ALTER TABLE public.user_wallet_vaults DROP CONSTRAINT IF EXISTS user_wallet_vaults_signature_type_check;
ALTER TABLE public.user_wallet_vaults ADD CONSTRAINT user_wallet_vaults_signature_type_check CHECK (signature_type IN (0, 1, 2, 3));
ALTER TABLE public.server_account_keys DROP CONSTRAINT IF EXISTS server_account_keys_signature_type_check;
ALTER TABLE public.server_account_keys ADD CONSTRAINT server_account_keys_signature_type_check CHECK (signature_type IN (0, 1, 2, 3));
NOTIFY pgrst, 'reload schema';
