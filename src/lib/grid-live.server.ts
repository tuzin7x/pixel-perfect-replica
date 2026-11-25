/**
 * GRID live score of a CS2 series as Polymarket shows it (owner decision 2026-11-25, option "a", with the risks told:
 * undocumented Polymarket route, may change or stop, data licensed by GRID). Read-only: the GRID series id from the
 * public Gamma event (`eventMetadata.gridSeriesId`, cached 10 min) and the series state (cached 1 s, shared by every
 * viewer). Display only (Live Log): never a pick, result, settlement or statistic input.
 */
import type { GridSeriesState } from "./engine/grid-score";

async function getJson(url: string, timeoutMs = 4000): Promise<any | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { accept: "application/json", "user-agent": "Mozilla/5.0 (7x Intelligence)" } });
    return res.ok ? await res.json() : null;
  } catch { return null; }
}

export async function gridSeriesIdOf(eventId: string): Promise<string | null> {
  if (!/^\d{1,12}$/.test(eventId)) return null;
  const { sharedCached } = await import("./shared-cache.server");
  return sharedCached(`grid-series-id-v1:${eventId}`, { ttlMs: 10 * 60_000, staleMs: 60 * 60_000, memoryOnly: true }, async () => {
    const e = await getJson(`https://gamma-api.polymarket.com/events/${eventId}`);
    const id = e?.eventMetadata?.gridSeriesId;
    return typeof id === "string" && /^\d{1,12}$/.test(id) ? id : null;
  }).catch(() => null);
}

export async function gridSeriesState(seriesId: string): Promise<GridSeriesState | null> {
  if (!/^\d{1,12}$/.test(seriesId)) return null;
  const { sharedCached } = await import("./shared-cache.server");
  return sharedCached(`grid-series-state-v1:${seriesId}`, { ttlMs: 1000, staleMs: 5000, memoryOnly: true }, async () => {
    const s = await getJson(`https://polymarket.com/api/esports/series-state?seriesId=${seriesId}`, 3000);
    if (!s || !Array.isArray(s.teams) || !Array.isArray(s.games)) return null;
    return s as GridSeriesState;
  }).catch(() => null);
}
