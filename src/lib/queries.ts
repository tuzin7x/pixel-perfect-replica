import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { loadEloReport } from "@/lib/elo-report-view";
import { MATCH_SELECT, readBoardMatches, readDataSources, readMatch, readMatchOpinion, readOpenOpinions, readRolesAndProfile } from "@/lib/board-readers";

/** Leituras do navegador (RLS como o usuário logado). */

/**
 * A short-lived cache of a server-verified user prevents a new Auth HTTP
 * round-trip on every client-side navigation. Auth events clear this cache.
 * RLS continues to authorize every database request independently.
 */
/** Closed site (owner 2026-11-24): the signed-in account's approval, read from its own row (RLS). */
export const accountApprovalQuery = (userId: string) => queryOptions({
  queryKey: ["auth", "approval", userId],
  staleTime: 30_000,
  retry: false,
  queryFn: async (): Promise<"approved" | "pending" | "rejected"> => {
    const { data, error } = await (supabase as any).from("account_approvals").select("status").eq("user_id", userId).maybeSingle();
    if (error) return "pending";
    return data?.status === "approved" ? "approved" : data?.status === "rejected" ? "rejected" : "pending";
  },
});

export const verifiedAuthUserQuery = queryOptions({
  queryKey: ["auth", "verified_user"],
  staleTime: 60_000,
  retry: false,
  // Local session first (instant, no network): the UI gate only needs to know
  // whether a session exists. Every server function and RLS policy still
  // verifies the token on each request, so this never weakens access control.
  queryFn: async () => {
    const { data: s } = await supabase.auth.getSession();
    if (s.session?.user) return s.session.user;
    const { data, error } = await supabase.auth.getUser();
    if (error) return null;
    return data.user;
  },
});

export const currentUserQuery = queryOptions({
  queryKey: ["me"],
  staleTime: 60_000,
  queryFn: async () => {
    const { data: sess } = await supabase.auth.getSession();
    const auth = sess.session?.user ? { user: sess.session.user } : (await supabase.auth.getUser()).data;
    if (!auth.user) return null;
    const { roles, profile } = await readRolesAndProfile(supabase, auth.user.id);
    return {
      id: auth.user.id,
      email: auth.user.email ?? "",
      isAdmin: (roles ?? []).some((r) => r.role === "admin" || r.role === "moderator" || r.role === "owner"),
      isOwner: (roles ?? []).some((r) => r.role === "owner"),
      /** Owner or admin (not moderator): sees Administração and grants moderator. */
      canAdministrate: (roles ?? []).some((r) => r.role === "owner" || r.role === "admin"),
      profile,
    };
  },
});

export const dataSourcesQuery = queryOptions({
  queryKey: ["data_sources"],
  // Cadence (DB incident 2026-11-09): the feed changes every ~3-4 min and Realtime
  // invalidates this key within 15 s of a change while the tab is visible, so polling
  // is only a backup for dropped Realtime packets.
  staleTime: 60_000,
  refetchInterval: 180_000,
  refetchIntervalInBackground: false,
  queryFn: () => readDataSources(supabase),
});

export const matchesQuery = queryOptions({
  queryKey: ["matches"],
  // Cadence (DB incident 2026-11-09): the feed changes every ~3-4 min and Realtime
  // invalidates this key within 15 s of a change while the tab is visible, so polling
  // is only a backup for dropped Realtime packets.
  staleTime: 30_000,
  refetchInterval: 90_000,
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: true,
  // Same read as the server-rendered first paint (board-readers.ts).
  queryFn: () => readBoardMatches(supabase),
});

export type MatchRow = Awaited<ReturnType<NonNullable<typeof matchesQuery.queryFn>>>[number];

/**
 * Fixtures the official source already closed in the last 18h. Used only so a
 * Polymarket-only card of the same series disappears once the game is over.
 */
export const recentlyClosedMatchesQuery = queryOptions({
  queryKey: ["matches_recently_closed"],
  // Cadence (DB incident 2026-11-09): the feed changes every ~3-4 min and Realtime
  // invalidates this key within 15 s of a change while the tab is visible, so polling
  // is only a backup for dropped Realtime packets.
  staleTime: 60_000,
  refetchInterval: 120_000,
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: true,
  queryFn: async () => {
    const since = new Date(Date.now() - 18 * 3600_000).toISOString();
    const { data, error } = await supabase
      .from("matches")
      .select(
        "id,status,scheduled_at,updated_at,format,team1_score,team2_score,winner_team_id,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name,logo_url),team2:teams!matches_team2_id_fkey(name,logo_url),tournament:tournaments(name)",
      )
      .in("status", ["finished", "cancelled"])
      .gte("scheduled_at", since)
      .order("scheduled_at", { ascending: false })
      .limit(300);
    if (error) throw error;
    return data;
  },
});

export { isMatchId } from "@/lib/board-readers";

export const matchQuery = (id: string) =>
  queryOptions({
    queryKey: ["match", id],
    // Live score: Realtime invalidates ["match"] within 15 s of a change; 60 s is the backup.
    staleTime: 20_000,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    // A malformed id in the URL can never be a fixture: `readMatch` answers "not found" instead
    // of sending it to PostgREST (400 / 22P02, which broke the whole page; bug hunt 2026-11-09).
    queryFn: () => readMatch(supabase, id),
  });

/**
 * Picks ALREADY recorded in the ledger for the open fixtures (performance v2, 2026-11-10): one
 * indexed, RLS-readable read, so the Painel shows them with its first screen instead of after
 * the whole dossier. Display of the frozen row only (R18): `recordedOpenPick` never re-derives.
 */
export const openOpinionsQuery = queryOptions({
  queryKey: ["open_opinions_v1"],
  staleTime: 60_000,
  refetchInterval: 3 * 60_000,
  refetchIntervalInBackground: false,
  retry: 0,
  queryFn: () => readOpenOpinions(supabase, Date.now()),
});

/** The ledger row of ONE fixture (unique per match), shared by the open and the closed pick box. */
export const matchOpinionQuery = (matchId: string) =>
  queryOptions({
    queryKey: ["match_opinion_v1", matchId],
    staleTime: 60_000,
    retry: 1,
    queryFn: () => readMatchOpinion(supabase, matchId),
  });

/** Competitive context: only stored, sourced match data, never guessed numbers. */
export const recentFinishedMatchesQuery = queryOptions({
  queryKey: ["finished_matches_for_comparison"],
  staleTime: 5 * 60_000,
  queryFn: async () => {
    const { data, error } = await supabase
      .from("matches")
      .select(MATCH_SELECT)
      .eq("status", "finished")
      .order("scheduled_at", { ascending: false })
      .limit(350);
    if (error) throw error;
    return data;
  },
});

export const matchMapsQuery = (matchId: string) =>
  queryOptions({
    queryKey: ["match_maps", matchId],
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("match_maps")
        .select("*, map:maps(id,display_name)")
        .eq("match_id", matchId)
        .order("order_index", { ascending: true });
      if (error) throw error;
      return data;
    },
  });

export const teamStatisticsQuery = (teamIds: string[]) =>
  queryOptions({
    queryKey: ["team_statistics", ...teamIds],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      if (!teamIds.length) return [];
      const { data, error } = await supabase
        .from("team_statistics")
        .select("*, map:maps(id,display_name)")
        .in("team_id", teamIds)
        .order("as_of", { ascending: false })
        .limit(150);
      if (error) throw error;
      return data;
    },
  });

export const activeRostersQuery = (teamIds: string[]) =>
  queryOptions({
    queryKey: ["active_rosters", ...teamIds],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      if (!teamIds.length) return [];
      const { data, error } = await supabase
        .from("rosters")
        .select("team_id,player_id,role,is_standin,source_id,player:players(id,nickname,country)")
        .in("team_id", teamIds)
        .is("left_at", null)
        .eq("confirmed", true)
        .limit(100);
      if (error) throw error;
      return data;
    },
  });

/** Historical samples are loaded in bounded pages; never count unfinished matches as training data. */
export const teamsQuery = queryOptions({
  queryKey: ["teams_directory"],
  staleTime: 5 * 60_000,
  queryFn: async () => {
    const { data, error } = await supabase
      .from("teams")
      .select("id,name,short_name,logo_url")
      .order("name")
      .limit(1000);
    if (error) throw error;
    return data;
  },
});

export const eloReportQuery = queryOptions({
  queryKey: ["elo_report_v1"],
  // 5 pages of 1 000 fixtures per refetch: results only change when a series
  // finishes (a few per hour), so 10 min instead of 3 (DB incident 2026-11-09).
  // Admin and /historico only: the match page reads its slice from the server
  // (getMatchElo, shared cache). Keyset pages, not OFFSET (elo-report-view.ts).
  staleTime: 5 * 60_000,
  refetchInterval: 10 * 60_000,
  refetchIntervalInBackground: false,
  queryFn: () => loadEloReport(supabase),
});

/** Registered models and training state, never a hard-coded version string. */
export const modelVersionsQuery = queryOptions({
  queryKey: ["model_versions"],
  staleTime: 60_000,
  queryFn: async () => {
    const { data, error } = await supabase
      .from("model_versions")
      .select("id,name,description,params,status,created_at")
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) throw error;
    return data;
  },
});

export const predictionsQuery = queryOptions({
  queryKey: ["predictions"],
  staleTime: 60_000,
  refetchInterval: 3 * 60_000,
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: true,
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
  // Admin only; `select *` carries the large `details` JSON of 50 runs. Jobs run every 3-5 min.
  staleTime: 30_000,
  refetchInterval: 60_000,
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

export type ClosedMatchRow = Awaited<
  ReturnType<NonNullable<typeof recentlyClosedMatchesQuery.queryFn>>
>[number];
