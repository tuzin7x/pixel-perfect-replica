CREATE OR REPLACE FUNCTION native_7x.integrity_board()
 RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  PERFORM native_7x.enforce_approval();
  RETURN QUERY SELECT (v - 'fix') || jsonb_build_object('fix', (v->'fix') - 'steps', 'logo1', la.file_name, 'logo2', lb.file_name,
      'computedAt', (extract(epoch from c.computed_at) * 1000)::bigint)
  FROM public.shared_cache c CROSS JOIN LATERAL jsonb_array_elements(c.payload->'rows') v
  LEFT JOIN native_7x.cito_team_art la ON la.team_id = CASE WHEN v->>'team1Id' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN (v->>'team1Id')::uuid END
  LEFT JOIN native_7x.cito_team_art lb ON lb.team_id = CASE WHEN v->>'team2Id' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN (v->>'team2Id')::uuid END
  WHERE c.key = '7x-native:integrity-board:v1';
END;
$function$;
CREATE OR REPLACE FUNCTION native_7x.integrity_decision(p_match uuid)
 RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  PERFORM native_7x.enforce_approval();
  RETURN QUERY SELECT c.payload || jsonb_build_object('steps', (SELECT v->'fix'->'steps' FROM public.shared_cache b
      CROSS JOIN LATERAL jsonb_array_elements(b.payload->'rows') v WHERE b.key = '7x-native:integrity-board:v1'
      AND v->>'matchId' = p_match::text LIMIT 1))
  FROM public.shared_cache c WHERE c.key = '7x-native:integrity-decision:v1:' || p_match::text;
END;
$function$;
CREATE OR REPLACE FUNCTION public.sevenx_integrity_board() RETURNS SETOF jsonb LANGUAGE sql STABLE SET search_path TO ''
AS $function$ SELECT * FROM native_7x.integrity_board() $function$;
CREATE OR REPLACE FUNCTION public.sevenx_integrity_decision(p_match uuid) RETURNS SETOF jsonb LANGUAGE sql STABLE SET search_path TO ''
AS $function$ SELECT * FROM native_7x.integrity_decision(p_match) $function$;
REVOKE ALL ON FUNCTION native_7x.integrity_board(), native_7x.integrity_decision(uuid), public.sevenx_integrity_board(), public.sevenx_integrity_decision(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION native_7x.integrity_board(), native_7x.integrity_decision(uuid), public.sevenx_integrity_board(), public.sevenx_integrity_decision(uuid) TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
