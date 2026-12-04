BEGIN;

CREATE TABLE IF NOT EXISTS native_7x.cito_view_priority (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  match_id uuid NOT NULL REFERENCES native_7x.cito_polymarket_scope(match_id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
ALTER TABLE native_7x.cito_view_priority ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE native_7x.cito_view_priority FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX IF NOT EXISTS cito_view_priority_expiry_idx ON native_7x.cito_view_priority(expires_at);

CREATE OR REPLACE FUNCTION public.sevenx_cito_watch_fixture(fixture uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE viewer uuid := auth.uid();
BEGIN
  PERFORM native_7x.enforce_approval();
  IF viewer IS NULL THEN RETURN false; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM native_7x.cito_polymarket_scope s JOIN public.matches m ON m.id=s.match_id
    WHERE s.match_id=fixture AND m.status IN ('upcoming','live')
      AND s.verified_at>now()-interval '30 minutes'
      AND m.scheduled_at BETWEEN now()-interval '8 hours' AND now()+interval '36 hours'
  ) THEN RETURN false; END IF;
  INSERT INTO native_7x.cito_view_priority AS current_view(user_id,match_id,expires_at)
  VALUES(viewer,fixture,now()+interval '45 seconds')
  ON CONFLICT(user_id) DO UPDATE
  SET match_id=EXCLUDED.match_id,expires_at=EXCLUDED.expires_at
  WHERE current_view.match_id<>EXCLUDED.match_id
    OR current_view.expires_at<=now()+interval '35 seconds';
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.sevenx_cito_viewed_fixtures()
RETURNS TABLE(cito_id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT s.cito_id
  FROM native_7x.cito_view_priority v
  JOIN public.account_approvals a ON a.user_id=v.user_id AND a.status='approved'
  JOIN native_7x.cito_polymarket_scope s ON s.match_id=v.match_id
  JOIN public.matches m ON m.id=s.match_id
  WHERE auth.jwt()->>'role'='service_role' AND v.expires_at>now()
    AND s.verified_at>now()-interval '30 minutes' AND m.status IN ('upcoming','live')
  GROUP BY s.cito_id
  ORDER BY max(v.expires_at) DESC,s.cito_id
  LIMIT 4;
$$;

REVOKE ALL ON FUNCTION public.sevenx_cito_watch_fixture(uuid),public.sevenx_cito_viewed_fixtures()
FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sevenx_cito_watch_fixture(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sevenx_cito_viewed_fixtures() TO service_role;

COMMIT;
NOTIFY pgrst,'reload schema';
