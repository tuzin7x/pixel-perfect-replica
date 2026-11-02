import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { refreshLiveMatchStatuses } from "@/lib/live-status.functions";

/** Keeps live fixtures fresh in the admin Preview, even without a published cron. */
export function useLiveStatus(isAdmin: boolean, matchId?: string) {
  const queryClient = useQueryClient();
  const refresh = useServerFn(refreshLiveMatchStatuses);
  const query = useQuery({
    queryKey: ["browser_live_status"],
    queryFn: () => refresh(),
    enabled: isAdmin,
    staleTime: 90_000,
    refetchInterval: 120_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: false,
  });

  useEffect(() => {
    if (query.data?.status !== "success" || query.data.updated < 1) return;
    void queryClient.invalidateQueries({ queryKey: ["matches"] });
    if (matchId) void queryClient.invalidateQueries({ queryKey: ["match", matchId] });
  }, [query.dataUpdatedAt, query.data, queryClient, matchId]);

  return query;
}
