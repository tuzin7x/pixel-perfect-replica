import { createServerFn } from "@tanstack/react-start";
import { winrateSeries, type OpinionLite } from "@/lib/opinion-ledger-view";
import type { PopulationCounts } from "@/lib/population-note";

/** Public, aggregate-only scoreboard of the official pregame picks recorded WITH a real
 * Polymarket odd (owner, 2026-11-11: a pick without an odd is never counted, and no odd is
 * ever assumed), for the landing and login
 * pages: totals, WinRate evolution, BO1/BO3 split and the last results (team
 * names only). No user data. Cached in memory for 30 s per server instance. */
export type PublicBotStats = {
  won: number; lost: number; pending: number; picks: number; winrate: number | null;
  bo1: { won: number; lost: number }; bo3: { won: number; lost: number };
  series: { n: number; winrate: number }[];
  recent: { id: string; picked: string; opponent: string; outcome: "won" | "lost"; at: string }[];
  live: number; upcoming24h: number; teams: number; finishedMatches: number;
  /** Who is inside the WinRate (auditor review 2026-11-09, round 2): preliminary picks vs recorded model. */
  population: PopulationCounts;
  updatedAt: string;
};

let cache: { at: number; data: PublicBotStats } | null = null;

export const getPublicBotStats = createServerFn({ method: "GET" }).handler(async (): Promise<PublicBotStats> => {
  // 2 min (was 30 s; DB incident 2026-11-09): the numbers only move when settlement runs (~5 min).
  if (cache && Date.now() - cache.at < 120_000) return cache.data;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db: any = supabaseAdmin;
  const rows: any[] = [];
  for (let from = 0; from < 20_000; from += 1000) {
    const { data, error } = await db.from("pregame_opinions")
      .select("id,outcome,kind,recorded_at,picked_team_id,team1_id,team2_id,scheduled_at,settled_at,reference_odds,match:matches(format)")
      .not("picked_team_id", "is", null).gt("reference_odds", 1).order("id").range(from, from + 999);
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
  const done = rows.filter((r) => r.outcome === "won" || r.outcome === "lost").sort((a, b) => (b.settled_at ?? "").localeCompare(a.settled_at ?? "")).slice(0, 14);
  const ids = [...new Set(done.flatMap((r) => [r.team1_id, r.team2_id]))];
  const { data: tn } = ids.length ? await db.from("teams").select("id,name").in("id", ids) : { data: [] };
  const name = new Map<string, string>((tn ?? []).map((t: any) => [t.id, t.name]));
  const decidedRows = rows.filter((r) => r.outcome === "won" || r.outcome === "lost");
  const prelim = decidedRows.filter((r) => r.kind !== "recorded_model");
  const population: PopulationCounts = { decided: decidedRows.length, preliminaryDecided: prelim.length,
    preliminaryDays: [...new Set(prelim.map((r) => String(r.recorded_at ?? "").slice(0, 10)).filter(Boolean))].sort(),
    modelDecided: decidedRows.length - prelim.length };
  const data: PublicBotStats = {
    won, lost, picks: rows.length, pending: rows.filter((r) => !r.outcome || r.outcome === "pending").length,
    winrate: won + lost ? won / (won + lost) : null, bo1: fmt("BO1"), bo3: fmt("BO3"),
    series: winrateSeries(lites).map((p) => ({ n: p.n, winrate: p.winrate })).slice(-80),
    recent: done.map((r) => ({ id: r.id, picked: name.get(r.picked_team_id) ?? "?", opponent: name.get(r.picked_team_id === r.team1_id ? r.team2_id : r.team1_id) ?? "?",
      outcome: r.outcome, at: r.settled_at ?? r.scheduled_at })),
    live: live ?? 0, upcoming24h: upcoming24h ?? 0, teams: teams ?? 0, finishedMatches: finishedMatches ?? 0,
    population, updatedAt: new Date().toISOString(),
  };
  cache = { at: Date.now(), data };
  return data;
});
