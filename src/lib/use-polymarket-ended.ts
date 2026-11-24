import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getPolymarketEnded } from "@/lib/polymarket-ended.functions";
import { seriesOverByScore, type SeriesEnded } from "@/lib/polymarket/series-ended";
import { sportsChannel } from "@/lib/polymarket/sports-live-socket";

/**
 * Fixtures that PandaScore still shows live but whose Polymarket series already ended (display only, R52).
 * Two sources: the shared server read (every 15 s; Gamma itself can lag ~5 min) and the official Sports channel,
 * one socket per page, which ends a series the moment it publishes `ended` or the deciding map score.
 */
export function usePolymarketEnded(enabled = true): Record<string, SeriesEnded> {
  const read = useServerFn(getPolymarketEnded);
  const q = useQuery({ queryKey: ["polymarket-ended"], queryFn: () => read(), enabled, staleTime: 10_000, refetchInterval: 15_000, refetchIntervalInBackground: false, meta: { persist: false } });
  const games = q.data?.games;
  const [ws, setWs] = useState<Record<string, SeriesEnded>>({});
  const key = games ? Object.entries(games).sort().map(([m, g]) => m + ":" + g).join(",") : "";
  useEffect(() => {
    if (!enabled || !games || typeof window === "undefined") return;
    const byGame = new Map(Object.entries(games).map(([m, g]) => [g, m]));
    if (!byGame.size) return;
    const ids = [...byGame.keys()];
    return sportsChannel().subscribe({
      filter: (raw) => ids.some((g) => raw.includes(g)),
      onMessage: (msg, at) => {
        const m = msg as { gameId?: unknown; score?: unknown; ended?: unknown } | null;
        const matchId = m && m.gameId != null ? byGame.get(String(m.gameId)) : undefined;
        if (!matchId || !seriesOverByScore(m!.score, m!.ended)) return;
        setWs((s) => (s[matchId] ? s : { ...s, [matchId]: { ended: true, leader: null, leaderPrice: null, at } }));
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, key]);
  return useMemo(() => ({ ...ws, ...(q.data?.ended ?? {}) }), [ws, q.data?.ended]);
}
