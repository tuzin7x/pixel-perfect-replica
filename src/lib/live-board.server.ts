/**
 * "Ao vivo" board (owner 2026-11-25: "coloca coisas realmente ao vivo"): for every live match with a Polymarket series
 * market, the live map and rounds (GRID via Polymarket, R52), the series score and each team's current chance (Gamma
 * price), plus the event link. Shared by every viewer, cached 5 s. Display only.
 */
type Db = any;
export interface LiveBoardRow {
  matchId: string; url: string | null; priceA: number | null;
  map: number | null; rounds: [number, number] | null; series: [number, number] | null; finished: boolean;
  /** Maps already played, in order (score of team A – team B). */
  played: { seq: number; a: number; b: number }[];
}

export async function readLiveBoard(db: Db): Promise<LiveBoardRow[]> {
  const { sharedCached } = await import("./shared-cache.server");
  return sharedCached("live-board-v2", { ttlMs: 5000, staleMs: 30_000, memoryOnly: true }, async () => {
    const { data: ms } = await db.from("matches").select("id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)").eq("status", "live").limit(20);
    if (!ms?.length) return [];
    const { data: links } = await db.from("match_market_links").select("match_id,condition_id,market_name").in("match_id", ms.map((m: any) => m.id));
    const { marketInfo, liveState, priceOf } = await import("./chart-jobs.server");
    const out: LiveBoardRow[] = [];
    await Promise.all(ms.map(async (m: any) => {
      const series = (links ?? []).filter((l: any) => l.match_id === m.id).find((l: any) => !/map \d|mapa \d|total|handicap|o\/u/i.test(String(l.market_name ?? "")));
      if (!series) return;
      const a = String(m.team1?.name ?? ""), b = String(m.team2?.name ?? "");
      const info = await marketInfo(String(series.condition_id)).catch(() => null);
      const live = info ? await liveState(info.eventId, a, b).catch(() => null) : null;
      const cur = live?.maps.find((x) => !x.finished && x.seq === live.map) ?? null;
      const pa = priceOf(info, a);
      const pb = pa === null ? priceOf(info, b) : null;
      out.push({ matchId: m.id, url: info?.url ?? null, priceA: pa ?? (pb === null ? null : 1 - pb),
        map: live?.map ?? null, rounds: cur ? [cur.a, cur.b] : null, series: live ? live.series : null, finished: !!live?.finished,
        played: (live?.maps ?? []).filter((x) => x.finished).map((x) => ({ seq: x.seq, a: x.a, b: x.b })) });
    }));
    return out;
  });
}
