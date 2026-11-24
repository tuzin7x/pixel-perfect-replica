/**
 * Live fixtures whose Polymarket series already ended, plus fixtures stuck "live" 12 h after kickoff (display only,
 * R52). One shared read every 30 s for every viewer (viewer-independent, R33): DB live fixtures -> their series
 * market -> public Gamma `markets?condition_ids=`. Never a result, settlement or winner.
 */
import type { SeriesEnded } from "./polymarket/series-ended";

type Db = any;
export async function readPolymarketEnded(db: Db): Promise<{ ended: Record<string, SeriesEnded>; readAt: number }> {
  const { sharedCached } = await import("./shared-cache.server");
  return sharedCached("pm-series-ended-v2", { ttlMs: 30_000, staleMs: 60_000 }, async () => {
    const { seriesEndedFromGamma, isStaleLive } = await import("./polymarket/series-ended");
    const now = Date.now();
    const { data: live } = await db.from("matches").select("id,scheduled_at").eq("status", "live").limit(60);
    const ended: Record<string, SeriesEnded> = {};
    for (const r of live ?? []) if (isStaleLive("live", Date.parse(r.scheduled_at), now)) ended[r.id] = { ended: true, leader: null, leaderPrice: null, stale: true };
    const ids = (live ?? []).map((r: any) => r.id as string).filter((id: string) => !ended[id]);
    if (!ids.length) return { ended, readAt: now };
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
          const s = matchId ? seriesEndedFromGamma(m) : null;
          if (matchId && s) ended[matchId] = s;
        }
      } catch { /* a failed read shows the fixture as before; never invents an end */ }
    }
    return { ended, readAt: now };
  });
}
