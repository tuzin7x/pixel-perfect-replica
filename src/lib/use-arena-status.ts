import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { claimDailyCoins, getMyArenaStatus } from "@/lib/arena-picks.functions";

export const ARENA_STATUS_KEY = ["arena_status_v1"] as const;

/** Caller's Coins / XP / level / rank (server-derived). */
export function useArenaStatus() {
  const fetch = useServerFn(getMyArenaStatus);
  return useQuery({
    queryKey: ARENA_STATUS_KEY,
    queryFn: () => fetch(),
    staleTime: 30_000,
    retry: 1,
  });
}

export function useClaimDailyCoins() {
  const claim = useServerFn(claimDailyCoins);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => claim(),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ARENA_STATUS_KEY });
      toast.success(r.claimed ? "+5 Coins resgatados!" : "Recompensa de hoje já resgatada.");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível resgatar."),
  });
}
