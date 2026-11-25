import { createServerFn } from "@tanstack/react-start";

/**
 * Public, aggregate-only numbers of the money monitor for the landing and login pages (2026-11-23, owner: the
 * landing no longer shows the paused bot's WinRate). Counts only; the ticker lists monitored matches by team
 * names and status, never a suspicion label, a wallet or a value per wallet. Cached 60 s per instance.
 */
export type PublicMonitorStats = {
  live: number;
  upcoming24h: number;
  trades24h: number;
  usd24h: number | null;
  wallets: number;
  flagged7d: number;
  monitored14d: number;
  lastTradeAt: string | null;
  ticker: { id: string; teamA: string; teamB: string; status: "live" | "upcoming"; at: string; tournament: string | null }[];
  updatedAt: string;
};

let cache: { at: number; data: PublicMonitorStats } | null = null;

/**
 * Landing numbers (owner 2026-11-25, "entro no site, tem um delay e depois aparecem as informações"): kept ready in the
 * shared cache and served at once (refreshed in the background when older than 60 s), and rendered with the page.
 */
export const getPublicMonitorStats = createServerFn({ method: "GET" }).handler(async (): Promise<PublicMonitorStats> => {
  if (cache && Date.now() - cache.at < 60_000) return cache.data;
  const { sharedCached } = await import("./shared-cache.server");
  const data = await sharedCached("public-monitor-v2", { ttlMs: 60_000, staleMs: 6 * 3_600_000 }, computePublicMonitorStats);
  cache = { at: Date.now(), data };
  return data;
});

async function computePublicMonitorStats(): Promise<PublicMonitorStats> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db: any = supabaseAdmin;
  const now = Date.now();
  const since24 = new Date(now - 86_400_000).toISOString();
  const { data: links } = await (await import("@/lib/db-pages.server")).fetchAllRows<any>((from, to) => db.from("match_market_links").select("match_id").order("id", { ascending: true }).range(from, to));
  const ids = [...new Set<string>((links ?? []).map((l: any) => l.match_id))];
  const { data: ms } = ids.length
    ? await db.from("matches")
        .select("id,status,scheduled_at,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name),tournament:tournaments(name)")
        .in("id", ids.slice(0, 500))
        .gte("scheduled_at", new Date(now - 14 * 86_400_000).toISOString())
        .lte("scheduled_at", new Date(now + 86_400_000).toISOString())
        .limit(500)
    : { data: [] };
  const rows = (ms ?? []) as any[];
  const live = rows.filter((m) => m.status === "live");
  const upcoming = rows.filter((m) => m.status !== "live" && m.status !== "finished" && Date.parse(m.scheduled_at) >= now - 3_600_000)
    .sort((a, b) => Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at));
  const [trades, wallets, flagged, last, vol] = await Promise.all([
    db.from("wallet_trades").select("id", { count: "exact", head: true }).gte("timestamp", since24),
    db.from("wallet_addresses").select("id", { count: "exact", head: true }),
    db.from("integrity_snapshots").select("match_id").in("verdict", ["alta", "extremamente_alta"])
      .gte("as_of", new Date(now - 7 * 86_400_000).toISOString()).limit(5000),
    db.from("wallet_trades").select("timestamp").order("timestamp", { ascending: false }).limit(1),
    // Every trade of 24 h (the single request stopped at 1 000 of ~25 000 rows; shared 60 s).
    import("./db-pages.server").then(({ fetchAllRows }) => fetchAllRows<any>((from, to) => db.from("wallet_trades").select("value_usd").gte("timestamp", since24).order("id", { ascending: true }).range(from, to))),
  ]);
  const usd = (vol.data ?? []).reduce((s: number, r: any) => s + (Number(r.value_usd) || 0), 0);
  const item = (m: any, status: "live" | "upcoming") => ({
    id: m.id, teamA: m.team1?.name ?? "Time 1", teamB: m.team2?.name ?? "Time 2", status, at: m.scheduled_at, tournament: m.tournament?.name ?? null,
  });
  const data: PublicMonitorStats = {
    live: live.length,
    upcoming24h: upcoming.filter((m) => Date.parse(m.scheduled_at) <= now + 86_400_000).length,
    trades24h: trades.count ?? 0,
    usd24h: vol.error ? null : Math.round(usd),
    wallets: wallets.count ?? 0,
    flagged7d: new Set((flagged.data ?? []).map((r: any) => r.match_id)).size,
    monitored14d: rows.length,
    lastTradeAt: last.data?.[0]?.timestamp ?? null,
    ticker: [...live.map((m) => item(m, "live")), ...upcoming.slice(0, 14).map((m) => item(m, "upcoming"))].slice(0, 16),
    updatedAt: new Date().toISOString(),
  };
  return data;
}
