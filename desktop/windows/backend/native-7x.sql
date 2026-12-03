BEGIN;

CREATE SCHEMA IF NOT EXISTS native_7x;
REVOKE ALL ON SCHEMA native_7x FROM PUBLIC;
GRANT USAGE ON SCHEMA native_7x TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION native_7x.enforce_approval()
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF auth.role() = 'service_role' THEN RETURN; END IF;
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT FROM public.account_approvals AS a WHERE a.user_id = auth.uid() AND a.status = 'approved'
  ) THEN
    RAISE EXCEPTION 'Conta sem aprovação para acessar o 7x' USING ERRCODE = '42501';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION native_7x.enforce_approval() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION native_7x.enforce_approval() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.sevenx_list_approvals()
RETURNS TABLE (user_id uuid, email text, status text, requested_at timestamptz, decided_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM native_7x.enforce_approval();
  IF NOT public.has_role(auth.uid(), 'owner'::public.app_role) THEN
    RAISE EXCEPTION 'Opção exclusiva da conta proprietária' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT a.user_id, a.email, a.status, a.requested_at, a.decided_at
    FROM public.account_approvals AS a ORDER BY a.requested_at DESC LIMIT 200;
END;
$$;

CREATE OR REPLACE FUNCTION public.sevenx_decide_approval(account uuid, approved boolean)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  next_status text := CASE WHEN approved THEN 'approved' ELSE 'rejected' END;
BEGIN
  PERFORM native_7x.enforce_approval();
  IF NOT public.has_role(auth.uid(), 'owner'::public.app_role)
    OR account IS NULL OR account = auth.uid() OR approved IS NULL THEN
    RAISE EXCEPTION 'Operação de conta indisponível' USING ERRCODE = '42501';
  END IF;
  UPDATE public.account_approvals AS a
  SET status = next_status, decided_at = now(), decided_by = auth.uid()
  WHERE a.user_id = account AND a.status IS DISTINCT FROM next_status;
  IF FOUND THEN
    INSERT INTO public.operations_audit_log(user_id, action, details)
    VALUES (auth.uid(), 'settings_saved', jsonb_build_object('accountApproval',
      jsonb_build_object('userId', account, 'status', next_status)));
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.sevenx_mark_notification_read(notice uuid)
RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$
  UPDATE public.notifications SET read_at = now()
  WHERE id = notice AND user_id = auth.uid() AND read_at IS NULL;
$$;

CREATE OR REPLACE FUNCTION public.sevenx_ml_forecasts()
RETURNS TABLE (created_at timestamptz, team1 text, team2 text, picked text, probability numeric, family text, outcome text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM native_7x.enforce_approval();
  RETURN QUERY
  SELECT f.created_at, a.name, b.name, p.name, round(f.team1_prob::numeric * 100, 1), v.family, f.outcome
  FROM public.ml_model_versions AS v
  JOIN public.shadow_forecasts AS f ON f.model_version = v.version
  JOIN public.teams AS a ON a.id = f.team1_id
  JOIN public.teams AS b ON b.id = f.team2_id
  LEFT JOIN public.teams AS p ON p.id = f.chosen_team_id
  ORDER BY f.created_at DESC LIMIT 100;
END;
$$;

CREATE OR REPLACE FUNCTION public.sevenx_fix_simulation()
RETURNS TABLE (entered_at timestamptz, team1 text, team2 text, team text, price numeric, stake_usd numeric,
  fee_usd numeric, result text, profit numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM native_7x.enforce_approval();
  RETURN QUERY
  WITH recent AS (
    SELECT f.entered_at, a.name as a, b.name as b, f.team, f.price, f.stake_usd, f.fee_usd,
      CASE
        WHEN m.status = 'cancelled' THEN 'void'
        WHEN m.status IS DISTINCT FROM 'finished' THEN 'pending'
        WHEN m.winner_team_id IS NULL OR m.winner_team_id NOT IN (m.team1_id, m.team2_id) THEN 'void'
        WHEN (f.side = 'A' AND m.winner_team_id = m.team1_id) OR
          (f.side = 'B' AND m.winner_team_id = m.team2_id) THEN 'won'
        ELSE 'lost'
      END AS result
    FROM public.fix_paper_entries AS f
    LEFT JOIN public.matches AS m ON m.id = f.match_id
    LEFT JOIN public.teams AS a ON a.id = m.team1_id
    LEFT JOIN public.teams AS b ON b.id = m.team2_id
    WHERE f.version = 'fix-paper-v1'
    ORDER BY f.entered_at DESC, f.id DESC LIMIT 20
  )
  SELECT r.entered_at, r.a, r.b, r.team, r.price::numeric, r.stake_usd::numeric, r.fee_usd::numeric, r.result,
    CASE r.result
      WHEN 'won' THEN (r.stake_usd / NULLIF(r.price, 0) - r.stake_usd - r.fee_usd)::numeric
      WHEN 'lost' THEN (-r.stake_usd - r.fee_usd)::numeric
      ELSE NULL
    END
  FROM recent AS r ORDER BY r.entered_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.sevenx_elo_estimates()
RETURNS TABLE (scheduled_at timestamptz, team1 text, team2 text, probability numeric, sufficient_data boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM native_7x.enforce_approval();
  RETURN QUERY
    SELECT m.scheduled_at, a.name, b.name, round((p.value ->> 3)::numeric * 100, 1),
      (p.value ->> 4)::boolean
    FROM public.shared_cache AS c
    CROSS JOIN LATERAL jsonb_array_elements(c.payload -> 'predictions') AS p(value)
    JOIN public.matches AS m
      ON m.id = (p.value ->> 0)::uuid AND m.team1_id = (p.value ->> 1)::uuid AND m.team2_id = (p.value ->> 2)::uuid
    JOIN public.teams AS a ON a.id = m.team1_id
    JOIN public.teams AS b ON b.id = m.team2_id
    WHERE c.key = '7x-native:elo:v1' AND c.computed_at > now() - interval '45 minutes'
      AND m.status IN ('upcoming', 'live') AND m.scheduled_at > now() - interval '4 hours'
    ORDER BY m.scheduled_at ASC LIMIT 100;
END;
$$;

REVOKE ALL ON FUNCTION public.sevenx_list_approvals(), public.sevenx_decide_approval(uuid, boolean),
  public.sevenx_mark_notification_read(uuid), public.sevenx_ml_forecasts(), public.sevenx_fix_simulation(),
  public.sevenx_elo_estimates()
  FROM public, anon;
GRANT EXECUTE ON FUNCTION public.sevenx_list_approvals(), public.sevenx_decide_approval(uuid, boolean),
  public.sevenx_mark_notification_read(uuid), public.sevenx_ml_forecasts(), public.sevenx_fix_simulation(),
  public.sevenx_elo_estimates()
  TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';
