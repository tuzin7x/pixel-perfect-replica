/**
 * Fills `team_aliases` with source `polymarket` (migration 0073) for outcome
 * labels that differ from our team names (e.g. "RoundsGG" for "ROUNDS"), with
 * the co_match rule of engine/team-identity.ts over recent Polymarket series
 * (open + recently closed Gamma events) and our own fixtures: >= 2 agreeing
 * series within 36h, ambiguity never links. Read by market-data.server.ts
 * (`loadPolymarketAliases`) before the plain normalised label. Runs in the
 * rosters sync; identity only, never prices.
 */
import { polymarketAliasProposals, type ExtSeries, type LocalFixture } from "@/lib/engine/team-identity";
import { normalizedTeam, seriesFromEvents } from "@/lib/polymarket/market-data";

type Db = any;
const WINDOW = 36 * 3600_000;

async function pageAll(q: () => any, max = 60_000): Promise<any[]> {
  const out: any[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await q().range(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export async function resolvePolymarketAliases(db: Db, opts: { closedPages?: number } = {}):
  Promise<{ series: number; proposals: number; inserted: number }> {
  const { loadMarkets, loadClosedEvents } = await import("@/lib/polymarket/market-data.server");
  const [open, closed] = await Promise.all([loadMarkets(), loadClosedEvents(opts.closedPages ?? 3)]);
  const all = seriesFromEvents([...open, ...closed]);
  if (!all.length) return { series: 0, proposals: 0, inserted: 0 };
  const lo = Math.min(...all.map((s) => s.at)) - WINDOW, hi = Math.max(...all.map((s) => s.at)) + WINDOW;
  const [aliasRows, teams, fixtures] = await Promise.all([
    pageAll(() => db.from("team_aliases").select("alias,team_id").eq("source", "polymarket").order("id"), 20_000),
    pageAll(() => db.from("teams").select("id,name").order("id")),
    pageAll(() => db.from("matches").select("scheduled_at,team1_id,team2_id")
      .gte("scheduled_at", new Date(lo).toISOString()).lte("scheduled_at", new Date(hi).toISOString())
      .not("team1_id", "is", null).not("team2_id", "is", null).order("id")),
  ]);
  const series: ExtSeries[] = all.map((s) => ({ at: s.at, a: s.a, b: s.b }));
  const fx: LocalFixture[] = fixtures.filter((f: any) => f.scheduled_at)
    .map((f: any) => ({ at: Date.parse(f.scheduled_at), t1: f.team1_id, t2: f.team2_id }));
  const existing = new Map<string, string>(aliasRows.map((r: any) => [r.alias, r.team_id]));
  const proposals = polymarketAliasProposals(series, teams, fx, existing, normalizedTeam);
  const rows = proposals.map((p) => ({ source: "polymarket", alias: p.alias, team_id: p.teamId, method: p.method, evidence: p.evidence }));
  let inserted = 0;
  for (let i = 0; i < rows.length; i += 200) {
    const { data, error } = await db.from("team_aliases")
      .upsert(rows.slice(i, i + 200), { onConflict: "source,alias", ignoreDuplicates: true }).select("id");
    if (error) throw error;
    inserted += (data ?? []).length;
  }
  return { series: series.length, proposals: proposals.length, inserted };
}
