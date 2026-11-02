import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/** Leituras do navegador (RLS como o usuário logado). */

export const currentUserQuery = queryOptions({
  queryKey: ["me"],
  queryFn: async () => {
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return null;
    const [{ data: roles }, { data: profile }] = await Promise.all([
      supabase.from("user_roles").select("role").eq("user_id", auth.user.id),
      supabase.from("profiles").select("*").eq("id", auth.user.id).maybeSingle(),
    ]);
    return {
      id: auth.user.id,
      email: auth.user.email ?? "",
      isAdmin: (roles ?? []).some((r) => r.role === "admin"),
      profile,
    };
  },
});

export const dataSourcesQuery = queryOptions({
  queryKey: ["data_sources"],
  staleTime: 20_000,
  refetchInterval: 60_000,
  refetchIntervalInBackground: false,
  queryFn: async () => {
    const { data, error } = await supabase.from("data_sources").select("*").order("priority");
    if (error) throw error;
    return data;
  },
});

const MATCH_SELECT =
  "*, tournament:tournaments(id,name,tier,is_lan), team1:teams!matches_team1_id_fkey(id,name,short_name,logo_url), team2:teams!matches_team2_id_fkey(id,name,short_name,logo_url)";

export const matchesQuery = queryOptions({
  queryKey: ["matches"],
  staleTime: 10_000,
  refetchInterval: 30_000,
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: true,
  queryFn: async () => {
    const { data, error } = await supabase
      .from("matches")
      .select(MATCH_SELECT)
      .order("scheduled_at", { ascending: true })
      .limit(500);
    if (error) throw error;
    return data;
  },
});

export type MatchRow = Awaited<ReturnType<NonNullable<typeof matchesQuery.queryFn>>>[number];

export const matchQuery = (id: string) =>
  queryOptions({
    queryKey: ["match", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("matches").select(MATCH_SELECT).eq("id", id).maybeSingle();
      if (error) throw error;
      return data;
    },
  });

export const predictionsQuery = queryOptions({
  queryKey: ["predictions"],
  queryFn: async () => {
    const { data, error } = await supabase
      .from("predictions")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw error;
    return data;
  },
});

export const backtestQuery = queryOptions({
  queryKey: ["backtest_results"],
  queryFn: async () => {
    const { data, error } = await supabase
      .from("backtest_results")
      .select("*")
      .order("evaluated_at", { ascending: false });
    if (error) throw error;
    return data;
  },
});

export const syncLogsQuery = queryOptions({
  queryKey: ["data_sync_logs"],
  staleTime: 10_000,
  refetchInterval: 30_000,
  refetchIntervalInBackground: false,
  queryFn: async () => {
    const { data, error } = await supabase
      .from("data_sync_logs")
      .select("*")
      .order("started_at", { ascending: false })
      .limit(50);
    if (error) throw error;
    return data;
  },
});
