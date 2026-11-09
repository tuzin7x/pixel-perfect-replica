import { createContext, useContext } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getLineOpenings } from "@/lib/line-open.functions";
import { orientLineOpen, type LineOpen, type OrientedLineOpen } from "@/lib/line-open";

/** Opening lines of the given fixtures (display only; see line-open.functions). */
export function useLineOpenings(matchIds: readonly string[]): Record<string, LineOpen> {
  const fetch = useServerFn(getLineOpenings);
  const ids = [...new Set(matchIds)].sort().slice(0, 80);
  const q = useQuery({
    queryKey: ["line_open_v1", ids.join(",")],
    queryFn: () => fetch({ data: { matchIds: ids } }),
    enabled: ids.length > 0,
    staleTime: 10 * 60_000,
  });
  return q.data ?? EMPTY;
}
const EMPTY: Record<string, LineOpen> = {};

/** Opening lines for the cards below a provider (Painel); empty elsewhere. */
export const LineOpenContext = createContext<Record<string, LineOpen>>(EMPTY);
export function useLineOpenFor(matchId: string, team1Id: string | null | undefined, team2Id: string | null | undefined): OrientedLineOpen {
  return orientLineOpen(useContext(LineOpenContext)[matchId], team1Id, team2Id);
}
