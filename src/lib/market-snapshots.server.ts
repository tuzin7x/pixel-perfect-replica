/**
 * Records ONE Polymarket series-winner quote per fixture in the last minutes
 * before kickoff (`market_kickoff_snapshots`, admin-only, append-only, DB
 * trigger rejects post-kickoff rows). Evaluation only: no model reads this
 * table; `engine/market-benchmark.ts` compares it with already-recorded
 * forecasts after settlement. Never places trades, never touches picks.
 */
import type { QuoteResult, LocalFixture } from "./polymarket/market-data";
import { pregameMarketFixture } from "./schedule-board";
import { writeWithNewColumns } from "./provenance-write";

type Db = any;
/** Capture window: kickoff in (now+1min, now+30min]. The settlement job runs every ~5 min. */
export const MARKET_SNAPSHOT_WINDOW_MS = 30 * 60_000;
const COLS = "id,status,scheduled_at,fetched_at,live_updated_at,format,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)";

export type MarketSnapshotDraft = {
  match_id: string; source: "polymarket"; market_id: string; market_url: string | null;
  /** Provenance (migration 0150): source_url = event URL, fetched_at = when the book was read. */
  source_id: "polymarket"; source_url: string | null; fetched_at: string;
  team1_id: string; team2_id: string; format: string; scheduled_at: string; observed_at: string;
  team1_ask: number | null; team1_bid: number | null; team2_ask: number | null; team2_bid: number | null;
  tradeable: boolean; liquidity: string;
};

const price = (x: number | null | undefined) => (typeof x === "number" && Number.isFinite(x) && x > 0 && x < 1 ? x : null);

/** Pure: quote → row. Requires an open book on both sides, observed before kickoff. */
export function snapshotDraft(fixture: { id: string; team1_id: string; team2_id: string; format: string; scheduled_at: string }, q: QuoteResult): MarketSnapshotDraft | null {
  if (q.matchId !== fixture.id || q.status !== "open" || !q.team1 || !q.team2 || q.resolved) return null;
  if (!(Date.parse(q.capturedAt) < Date.parse(fixture.scheduled_at))) return null;
  return {
    match_id: fixture.id, source: "polymarket", market_id: q.marketId, market_url: q.marketUrl ?? null,
    source_id: "polymarket", source_url: q.marketUrl ?? null, fetched_at: q.capturedAt,
    team1_id: fixture.team1_id, team2_id: fixture.team2_id, format: fixture.format, scheduled_at: fixture.scheduled_at,
    observed_at: q.capturedAt,
    team1_ask: price(q.team1.ask), team1_bid: price(q.team1.bid), team2_ask: price(q.team2.ask), team2_bid: price(q.team2.bid),
    tradeable: q.tradeable, liquidity: q.liquidity,
  };
}

/** Missing table (migration not applied yet) is reported, never thrown. */
const missingTable = (e: any) => e && (e.code === "42P01" || e.code === "PGRST205" || /market_kickoff_snapshots/.test(String(e.message ?? "")) && /not find|does not exist/i.test(String(e.message ?? "")));

export async function recordMarketSnapshots(db: Db, now = Date.now(),
  fetchQuotes?: (f: LocalFixture[]) => Promise<{ quotes: Record<string, QuoteResult> }>,
): Promise<{ recorded: number; eligible: number; unavailable?: true }> {
  const { data: fixtures, error } = await db.from("matches").select(COLS)
    .in("status", ["upcoming", "postponed"]).not("team1_id", "is", null).not("team2_id", "is", null)
    .gt("scheduled_at", new Date(now + 60_000).toISOString())
    .lte("scheduled_at", new Date(now + MARKET_SNAPSHOT_WINDOW_MS).toISOString())
    .order("scheduled_at", { ascending: true }).limit(100);
  if (error) throw error;
  // Upcoming or a PandaScore-confirmed reschedule (schedule-board rule); never "em verificação".
  const valid = (fixtures ?? []).filter((m: any) => m.team1?.name && m.team2?.name && pregameMarketFixture(m, now) &&
    ["BO1", "BO3", "BO5"].includes(String(m.format ?? "").toUpperCase()));
  if (!valid.length) return { recorded: 0, eligible: 0 };
  const { data: existing, error: exErr } = await db.from("market_kickoff_snapshots").select("match_id")
    .eq("source", "polymarket").in("match_id", valid.map((m: any) => m.id));
  if (exErr) { if (missingTable(exErr)) return { recorded: 0, eligible: valid.length, unavailable: true }; throw exErr; }
  const have = new Set((existing ?? []).map((r: any) => r.match_id));
  const todo = valid.filter((m: any) => !have.has(m.id));
  if (!todo.length) return { recorded: 0, eligible: valid.length };
  const load = fetchQuotes ?? (async (f: LocalFixture[]) => (await import("./polymarket/market-data.server")).getPolymarketQuotesForFixtures(f));
  const { quotes } = await load(todo.map((m: any): LocalFixture => ({ id: m.id, team1Name: m.team1.name, team2Name: m.team2.name,
    scheduledAt: m.scheduled_at, format: String(m.format).toUpperCase(), status: "upcoming" })));
  const rows = todo.flatMap((m: any) => {
    const q = quotes[m.id];
    const d = q ? snapshotDraft({ id: m.id, team1_id: m.team1_id, team2_id: m.team2_id, format: String(m.format).toUpperCase(), scheduled_at: m.scheduled_at }, q) : null;
    return d ? [d] : [];
  });
  if (!rows.length) return { recorded: 0, eligible: valid.length };
  // Provenance columns: migration 0150 (retried without them while it is pending).
  const { data, error: insErr } = await writeWithNewColumns(rows, ["source_id", "source_url", "fetched_at"],
    (r): PromiseLike<{ data: { id: string }[] | null; error: any }> => db.from("market_kickoff_snapshots")
      .upsert(r, { onConflict: "match_id,source", ignoreDuplicates: true }).select("id"));
  if (insErr) { if (missingTable(insErr)) return { recorded: 0, eligible: valid.length, unavailable: true }; throw insErr; }
  return { recorded: (data ?? []).length, eligible: valid.length };
}
