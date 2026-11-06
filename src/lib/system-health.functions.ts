import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type JobHealth = { jobType: string; lastAt: string | null; lastStatus: string | null; lastOkAt: string | null;
  runs24h: number; errors24h: number; avgSeconds: number | null };
export type SystemHealth = {
  jobs: JobHealth[];
  oddsTicks: { last: string | null; last2h: number };
  liquipedia: { lastMapAt: string | null; maps7d: number; aliases: number; links: number; linked: number };
  shadow: { version: string; last24h: number; pending: number }[];
  checkedAt: string;
};

/** Admin-only, read-only technical health: job durations/failures, data freshness. */
export const getSystemHealth = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<SystemHealth> => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (!isAdmin) throw new Error("Acesso restrito a administradores.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db: any = supabaseAdmin;
    const now = Date.now(), d1 = new Date(now - 86400_000).toISOString();
    const { data: logs } = await db.from("data_sync_logs").select("job_type,status,started_at,finished_at")
      .gte("started_at", new Date(now - 3 * 86400_000).toISOString()).order("started_at", { ascending: false }).limit(5000);
    const by = new Map<string, any[]>();
    for (const l of logs ?? []) by.set(l.job_type, [...(by.get(l.job_type) ?? []), l]);
    const jobs: JobHealth[] = [...by].map(([jobType, ls]) => {
      const day = ls.filter((l) => l.started_at >= d1);
      const durs = day.filter((l) => l.finished_at).map((l) => (Date.parse(l.finished_at) - Date.parse(l.started_at)) / 1000).filter((x) => x >= 0);
      return { jobType, lastAt: ls[0]?.started_at ?? null, lastStatus: ls[0]?.status ?? null,
        lastOkAt: ls.find((l) => l.status === "success")?.started_at ?? null, runs24h: day.length,
        errors24h: day.filter((l) => l.status === "error" || l.status === "partial").length,
        avgSeconds: durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : null };
    }).sort((a, b) => (b.lastAt ?? "").localeCompare(a.lastAt ?? ""));
    const [ticksLast, ticks2h, lpLast, lp7, aliases, links, linked, shadowRows] = await Promise.all([
      db.from("polymarket_odds_ticks").select("observed_at").order("observed_at", { ascending: false }).limit(1),
      db.from("polymarket_odds_ticks").select("id", { count: "exact", head: true }).gte("observed_at", new Date(now - 2 * 3600_000).toISOString()),
      db.from("liquipedia_map_results").select("fetched_at").order("fetched_at", { ascending: false }).limit(1),
      db.from("liquipedia_map_results").select("id", { count: "exact", head: true }).gte("fetched_at", new Date(now - 7 * 86400_000).toISOString()),
      db.from("team_aliases").select("id", { count: "exact", head: true }),
      db.from("liquipedia_tournament_links").select("pandascore_name", { count: "exact", head: true }),
      db.from("liquipedia_tournament_links").select("pandascore_name", { count: "exact", head: true }).not("liquipedia_title", "is", null),
      db.from("shadow_forecasts").select("model_version,outcome,created_at").gte("created_at", new Date(now - 3 * 86400_000).toISOString()).limit(20000),
    ]);
    const sv = new Map<string, { last24h: number; pending: number }>();
    for (const r of shadowRows.data ?? []) {
      const s = sv.get(r.model_version) ?? { last24h: 0, pending: 0 };
      if (r.created_at >= d1) s.last24h++;
      if (r.outcome === "pending") s.pending++;
      sv.set(r.model_version, s);
    }
    return {
      jobs,
      oddsTicks: { last: ticksLast.data?.[0]?.observed_at ?? null, last2h: ticks2h.count ?? 0 },
      liquipedia: { lastMapAt: lpLast.data?.[0]?.fetched_at ?? null, maps7d: lp7.count ?? 0, aliases: aliases.count ?? 0, links: links.count ?? 0, linked: linked.count ?? 0 },
      shadow: [...sv].map(([version, s]) => ({ version, ...s })).sort((a, b) => a.version.localeCompare(b.version)),
      checkedAt: new Date(now).toISOString(),
    };
  });
