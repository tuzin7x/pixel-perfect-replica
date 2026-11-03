REVOKE EXECUTE ON FUNCTION public.arena_coin_balance(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.arena_coin_balance(uuid) TO authenticated, service_role;