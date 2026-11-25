import { useQuery } from "@tanstack/react-query";

export const ELITE_KEY = ["elite-wallets-v2"] as const;

/** The owner's hand-picked elite wallets (lower-case), shared by every wallet chip on the page. */
export function useEliteSet(): Set<string> {
  const q = useQuery({
    queryKey: ELITE_KEY,
    queryFn: async () => (await import("@/lib/elite-wallets.functions")).listEliteWallets(),
    staleTime: 60_000, retry: false, select: (d) => new Set(Array.isArray(d?.addresses) ? d.addresses : []),
  });
  return q.data ?? EMPTY;
}
const EMPTY = new Set<string>();
