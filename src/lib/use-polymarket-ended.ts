import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getPolymarketEnded } from "@/lib/polymarket-ended.functions";

/** Fixtures that PandaScore still shows live but whose Polymarket series already ended (display only). */
export function usePolymarketEnded(enabled = true) {
  const read = useServerFn(getPolymarketEnded);
  const q = useQuery({ queryKey: ["polymarket-ended"], queryFn: () => read(), enabled, staleTime: 20_000, refetchInterval: 30_000, refetchIntervalInBackground: false, meta: { persist: false } });
  return q.data?.ended ?? {};
}
