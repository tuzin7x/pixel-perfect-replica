/**
 * Live fixtures whose Polymarket series already ended (the source's `ended` flag OR one side already has the maps
 * it needs in the score), plus fixtures stuck "live" 12 h after kickoff (display only, R52). One shared read every
 * 15 s for every viewer (viewer-independent, R33): DB live fixtures -> their series market -> public Gamma
 * `markets?condition_ids=`. Gamma caches each answer up to ~5 min, so the browser also listens to the official
 * Sports channel by `gameId` (returned here) and ends a series the moment the channel says so.
 * Also keeps the first time the 7x saw each end (one `shared_cache` row) for "acabou há X min" and the final report.
 * Never a result, settlement or winner.
 */
import type { SeriesEnded } from "./polymarket/series-ended";

type Db = any;
export const ENDED_FIRST_SEEN_KEY = "pm-ended-first-seen-v1";
const KEEP_MS = 48 * 3_600_000;
export interface PolymarketEnded { ended: Record<string, SeriesEnded>; games: Record<string, string>; readAt: number }

async function readFirstSeen(db: Db): Promise<Record<string, number>> {
  const { data } = await db.from("shared_cache").select("payload").eq("key", ENDED_FIRST_SEEN_KEY).maybeSingle();
  const p = data?.payload;
  return p && typeof p === "object" ? (p as Record<string, number>) : {};
}
/** First time each fixture was seen ended (ms), last 48 h. */
export async function endedFirstSeen(db: Db): Promise<Record<string, number>> {
  return readFirstSeen(db).catch(() => ({}));
}

export async function readPolymarketEnded(db: Db): Promise<PolymarketEnded> {
  const { sharedCached } = await import("./shared-cache.server");
  return sharedCached("pm-series-ended-v3", { ttlMs: 15_000, staleMs: 45_000 }, async () => {
    const { seriesEndedFromGamma, isStaleLive } = await import("./polymarket/series-ended");
    const now = Date.now();
    const { data: live } = await db.from("matches").select("id,scheduled_at").eq("status", "live").limit(60);
    const ended: Record<string, SeriesEnded> = {};
    const games: Record<string, string> = {};
    for (const r of live ?? []) if (isStaleLive("live", Date.parse(r.scheduled_at), now)) ended[r.id] = { ended: true, leader: null, leaderPrice: null, stale: true };
    const ids = (live ?? []).map((r: any) => r.id as string).filter((id: string) => !ended[id]);
    if (ids.length) {
      const { data: links } = await db.from("match_market_links").select("match_id,condition_id,market_name").in("match_id", ids).limit(600);
      // The series-winner market of each fixture: its title carries the format "(BO3)", map markets do not.
      const series = new Map<string, string>();
      for (const l of links ?? []) if (/\(BO\d\)/i.test(String(l.market_name ?? "")) && !series.has(l.match_id)) series.set(l.match_id, String(l.condition_id));
      const byCond = new Map([...series].map(([m, c]) => [c.toLowerCase(), m]));
      const conds = [...byCond.keys()];
      for (let i = 0; i < conds.length; i += 20) {
        const qs = conds.slice(i, i + 20).map((c) => "condition_ids=" + encodeURIComponent(c)).join("&");
        try {
          const res = await fetch("https://gamma-api.polymarket.com/markets?" + qs, { signal: AbortSignal.timeout(8000), headers: { Accept: "application/json" } });
          if (!res.ok) continue;
          for (const m of (await res.json()) as any[]) {
            const matchId = byCond.get(String(m?.conditionId ?? "").toLowerCase());
            if (!matchId) continue;
            const gid = m?.events?.[0]?.gameId;
            if (gid !== undefined && gid !== null && /^\d{1,12}$/.test(String(gid))) games[matchId] = String(gid);
            const s = seriesEndedFromGamma(m);
            if (s) ended[matchId] = s;
          }
        } catch { /* a failed read shows the fixture as before; never invents an end */ }
      }
    }
    // First time seen ended: kept across reads (and across the DB status turning "finished").
    try {
      const seen = await readFirstSeen(db);
      let changed = false;
      for (const id of Object.keys(ended)) if (!seen[id]) { seen[id] = now; changed = true; }
      for (const [id, at] of Object.entries(seen)) if (now - at > KEEP_MS) { delete seen[id]; changed = true; }
      for (const id of Object.keys(ended)) { const at = seen[id]; if (at !== undefined) ended[id]!.at = at; }
      if (changed) await db.from("shared_cache").upsert({ key: ENDED_FIRST_SEEN_KEY, payload: seen, computed_at: new Date(now).toISOString() }, { onConflict: "key" });
    } catch { /* the time is a nicety; the end itself still shows */ }
    return { ended, games, readAt: now };
  });
}

