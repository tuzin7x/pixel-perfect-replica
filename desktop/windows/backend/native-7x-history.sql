BEGIN;

-- Keep the existing desktop RPCs intact for earlier versions of the installer.
CREATE OR REPLACE FUNCTION public.sevenx_ml_archive(research boolean DEFAULT false)
RETURNS TABLE (id uuid, created_at timestamptz, scheduled_at timestamptz, team1 text, team2 text,
  picked text, probability numeric, family text, version text, outcome text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM native_7x.enforce_approval();
  IF research AND NOT (public.has_role(auth.uid(), 'admin'::public.app_role)
                      OR public.has_role(auth.uid(), 'owner'::public.app_role)) THEN
    RAISE EXCEPTION 'Histórico de pesquisa restrito à equipe do 7x' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT f.id, f.created_at, f.scheduled_at, a.name, b.name, p.name,
      round(f.team1_prob::numeric * 100, 1), COALESCE(v.family, 'Pesquisa'), f.model_version, f.outcome
    FROM public.shadow_forecasts AS f
    LEFT JOIN public.ml_model_versions AS v ON v.version = f.model_version
    LEFT JOIN public.teams AS a ON a.id = f.team1_id
    LEFT JOIN public.teams AS b ON b.id = f.team2_id
    LEFT JOIN public.teams AS p ON p.id = f.chosen_team_id
    WHERE (research AND v.id IS NULL) OR (NOT research AND v.id IS NOT NULL);
END;
$$;

CREATE OR REPLACE FUNCTION public.sevenx_ml_registry()
RETURNS TABLE (version text, family text, status text, trained_at timestamptz, data_cutoff_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM native_7x.enforce_approval();
  RETURN QUERY SELECT m.version, m.family, m.status, m.trained_at, m.data_cutoff_at FROM public.ml_model_versions AS m;
END;
$$;

CREATE OR REPLACE FUNCTION public.sevenx_elo_archive()
RETURNS TABLE (id uuid, created_at timestamptz, resolved_at timestamptz, team1 text, team2 text,
  winner text, probability numeric, brier numeric, status text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM native_7x.enforce_approval();
  RETURN QUERY
    SELECT p.id, p.created_at, p.resolved_at, a.name, b.name, w.name, round(p.team1_win_prob::numeric * 100, 1),
      round(p.brier::numeric, 4), CASE WHEN p.resolved_at IS NULL THEN 'pending' ELSE 'settled' END
    FROM public.predictions AS p
    LEFT JOIN public.teams AS a ON a.id = CASE WHEN pg_input_is_valid(p.inputs_snapshot ->> 'team1Id', 'uuid')
      THEN (p.inputs_snapshot ->> 'team1Id')::uuid END
    LEFT JOIN public.teams AS b ON b.id = CASE WHEN pg_input_is_valid(p.inputs_snapshot ->> 'team2Id', 'uuid')
      THEN (p.inputs_snapshot ->> 'team2Id')::uuid END
    LEFT JOIN public.teams AS w ON w.id = p.actual_winner_team_id
    WHERE p.model_version_id = 'elo-series-v1' AND p.is_pre_match;
END;
$$;

CREATE OR REPLACE FUNCTION public.sevenx_data_status()
RETURNS TABLE (source text, status text, checked_at timestamptz, records bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM native_7x.enforce_approval();
  RETURN QUERY
    SELECT 'Partidas e resultados'::text, 'Disponível'::text, max(m.fetched_at), count(*) FROM public.matches AS m
    UNION ALL SELECT 'Palpites publicados', 'Histórico', max(o.recorded_at), count(*) FROM public.pregame_opinions AS o
    UNION ALL SELECT 'Modelos ML', 'Disponível', max(v.trained_at), count(*) FROM public.ml_model_versions AS v
    UNION ALL SELECT 'Última execução do ML', r.status::text, r.finished_at, NULL::bigint FROM (
      SELECT l.status, l.finished_at FROM public.ml_runs AS l WHERE l.kind = 'predict' ORDER BY l.started_at DESC LIMIT 1
    ) AS r
    UNION ALL SELECT 'Agenda futura', 'Próximas partidas', max(m.fetched_at), count(*) FROM public.matches AS m
      WHERE m.status = 'upcoming' AND m.scheduled_at >= now();
END;
$$;

REVOKE ALL ON FUNCTION public.sevenx_ml_archive(boolean), public.sevenx_ml_registry(),
  public.sevenx_elo_archive(), public.sevenx_data_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sevenx_ml_archive(boolean), public.sevenx_ml_registry(),
  public.sevenx_elo_archive(), public.sevenx_data_status() TO authenticated;

COMMIT;

-- Largest histories in the restored backup are ordered by event time and UUID.
CREATE INDEX CONCURRENTLY IF NOT EXISTS sevenx_native_map_archive_order
  ON public.liquipedia_map_results (played_at DESC NULLS LAST, id DESC);
CREATE INDEX CONCURRENTLY IF NOT EXISTS sevenx_native_wallet_archive_order
  ON public.wallet_trades ("timestamp" DESC, id DESC);

NOTIFY pgrst, 'reload schema';
