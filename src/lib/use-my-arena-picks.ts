import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getMyArenaPicks } from "@/lib/arena-picks.functions";

/** The signed-in user's own Arena picks (shared cache key with My Bets). */
export function useMyArenaPicks() {
  const fetchPicks = useServerFn(getMyArenaPicks);
  return useQuery({
    queryKey: ["arena_my_picks"],
    queryFn: () => fetchPicks(),
    staleTime: 30_000,
    retry: 1,
  });
}

/** matchId → name of the team the user picked. */
export function useMyArenaPickNames(): Map<string, string> {
  const q = useMyArenaPicks();
  return useMemo(
    () => new Map((q.data?.picks ?? []).map((p) => [p.matchId, p.pickedName ?? "seu time"])),
    [q.data],
  );
}
