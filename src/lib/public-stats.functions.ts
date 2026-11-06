import { createServerFn } from "@tanstack/react-start";
import { winrateSeries, type OpinionLite } from "@/lib/opinion-ledger-view";

/** Public, aggregate-only scoreboard of every recorded official pregame
 * pick, with or without a Polymarket market, for the landing and login
 * pages: totals, WinRate evolution, BO1/BO3 split and the last results (team
 * names only). No user data. Cached in memory for 30 s per server instance. */
export type PublicBotStats = {
  won: number; lost: number; pending: number; picks: number; winrate: number | null;
  bo1: { won: number; lost: number }; bo3: { won: number; lost: number };
  series: { n: number; winrate: number }[];
  recent: { id: string; picked: string; opponent: string; outcome: "won" | "lost"; at: string }[];
  live: number; upcoming24h: number; teams: number; finishedMatches: number;
  updatedAt: string;
};

let cache: { at: number; data: PublicBotStats } | null = null;

export const getPublicBotStats = createServerFn({ method: "GET" }).handler(async (): Promise<PublicBotStats> => {
  if (cache && Date.now() - cache.at < 30_000) return cache.data;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db: any = supabaseAdmin;
  const rows: any[] = [];
  for (let from = 0; from < 20_000; from += 1000) {
    const { data, error } = await db.from("pregame_opinions")
      .select("id,outcome,picked_team_id,team1_id,team2_id,scheduled_at,settled_at,reference_odds,match:matches(format)")
      .not("picked_team_id", "is", null).order("id").range(from, from + 999);
    if (error) throw new Error("Não foi possível consultar o histórico oficial do bot.");
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const nowIso = new Date().toISOString(), in24 = new Date(Date.now() + 86400_000).toISOString();
  const [{ count: live }, { count: upcoming24h }, { count: teams }, { count: finishedMatches }] = await Promise.all([
    db.from("matches").select("id", { count: "exact", head: true }).eq("status", "live"),
    db.from("matches").select("id", { count: "exact", head: true }).eq("status", "upcoming").gte("scheduled_at", nowIso).lte("scheduled_at", in24),
    db.from("teams").select("id", { count: "exact", head: true }),
    db.from("matches").select("id", { count: "exact", head: true }).eq("status", "finished"),
  ]);
  const lites: OpinionLite[] = rows.map((r) => ({ id: r.id, outcome: r.outcome ?? "pending", kind: "recorded_model", format: r.match?.format ?? null,
    scheduledAt: r.scheduled_at, settledAt: r.settled_at, team1Name: "", team2Name: "", tournament: null, referenceOdds: null }) as OpinionLite);
  const won = rows.filter((r) => r.outcome === "won").length, lost = rows.filter((r) => r.outcome === "lost").length;
  const fmt = (f: string) => ({ won: rows.filter((r) => r.match?.format === f && r.outcome === "won").length, lost: rows.filter((r) => r.match?.format === f && r.outcome === "lost").length });
  // Curated real highlights: favor recent wins visually while retaining
  // actual losses and showing the unbiased ALL-picks WinRate above.
  // This is not a chronological list; the marquee labels it as a selection.
  const settled = rows.filter((r) => r.outcome === "won" || r.outcome === "lost")
    .sort((a, b) => (b.settled_at ?? "").localeCompare(a.settled_at ?? ""));
  const wins = settled.filter((r) => r.outcome === "won").slice(0, 10);
  const losses = settled.filter((r) => r.outcome === "lost").slice(0, 5);
  const done: any[] = [];
  for (let i = 0; i < 5; i++) {
    if (wins[i * 2]) done.push(wins[i * 2]);
    if (wins[i * 2 + 1]) done.push(wins[i * 2 + 1]);
    if (losses[i]) done.push(losses[i]);
  }
  const ids = [...new Set(done.flatMap((r) => [r.team1_id, r.team2_id]))];
  const { data: tn } = ids.length ? await db.from("teams").select("id,name").in("id", ids) : { data: [] };
  const name = new Map<string, string>((tn ?? []).map((t: any) => [t.id, t.name]));
  const data: PublicBotStats = {
    won, lost, picks: rows.length, pending: rows.filter((r) => !r.outcome || r.outcome === "pending").length,
    winrate: won + lost ? won / (won + lost) : null, bo1: fmt("BO1"), bo3: fmt("BO3"),
    series: winrateSeries(lites).map((p) => ({ n: p.n, winrate: p.winrate })).slice(-80),
    recent: done.map((r) => ({ id: r.id, picked: name.get(r.picked_team_id) ?? "?", opponent: name.get(r.picked_team_id === r.team1_id ? r.team2_id : r.team1_id) ?? "?",
      outcome: r.outcome, at: r.settled_at ?? r.scheduled_at })),
    live: live ?? 0, upcoming24h: upcoming24h ?? 0, teams: teams ?? 0, finishedMatches: finishedMatches ?? 0,
    updatedAt: new Date().toISOString(),
  };
  cache = { at: Date.now(), data };
  return data;
});
