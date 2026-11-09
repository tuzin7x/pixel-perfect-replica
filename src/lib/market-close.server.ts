/**
 * Bounded service-role read of the closing price (`engine/market-close.ts`) for
 * a given set of fixtures. Small database: only the fixtures asked for, minimal
 * columns, per-fixture close windows (index (match_id, observed_at)), pages
 * ordered by a unique key and an explicit error at the cap instead of silently
 * dropping rows. Evaluation only; never a model input.
 */
import { CLOSE_MAX_GAP_MS, closingPrices, tickWindowFilter, type CloseQuote, type MarketClose } from "@/lib/engine/market-close";

type Db = any;
const QUOTE_COLS = "id,match_id,observed_at,tradeable,team1_id,team2_id,team1_ask,team1_bid,team2_ask,team2_bid";
/** Fixtures per `or` request: keeps the URL far below proxy limits (~110 chars each). */
const TICK_CHUNK = 25;
const ID_CHUNK = 150;
const PAGE = 1000;

async function pagedStrict(q: () => any, max: number, what: string): Promise<any[]> {
  const out: any[] = [];
  for (let from = 0; ; from += PAGE) {
    if (from >= max) throw new Error(`Leitura de ${what} acima do teto de ${max} linhas; nada foi cortado em silêncio.`);
    const { data, error } = await q().range(from, from + PAGE - 1);
    if (error) throw new Error(`Falha ao ler ${what}.`);
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

/** Real start (`matches.scheduled_at`) of each fixture. */
export async function realStarts(db: Db, matchIds: readonly string[]): Promise<{ id: string; scheduled_at: string | null }[]> {
  const ids = [...new Set(matchIds)];
  const out: { id: string; scheduled_at: string | null }[] = [];
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const { data, error } = await db.from("matches").select("id,scheduled_at").in("id", ids.slice(i, i + ID_CHUNK));
    if (error) throw new Error("Falha ao ler o início real das partidas.");
    out.push(...(data ?? []));
  }
  return out;
}

/** Closing price per fixture: tick close, else the labelled T-30 snapshot. */
export async function loadMarketCloses(db: Db, matchIds: readonly string[], opts: { maxRows?: number } = {}): Promise<Map<string, MarketClose>> {
  const max = opts.maxRows ?? 40_000;
  const fixtures = (await realStarts(db, matchIds)).filter((f): f is { id: string; scheduled_at: string } => !!f.scheduled_at);
  const ticks: CloseQuote[] = [];
  for (let i = 0; i < fixtures.length; i += TICK_CHUNK) {
    const chunk = fixtures.slice(i, i + TICK_CHUNK);
    const or = tickWindowFilter(chunk, CLOSE_MAX_GAP_MS);
    ticks.push(...await pagedStrict(() => db.from("polymarket_odds_ticks").select(QUOTE_COLS).eq("tradeable", true).or(or)
      .order("match_id", { ascending: true }).order("observed_at", { ascending: true }).order("id", { ascending: true }), max, "ticks de fechamento"));
  }
  const withTick = closingPrices(fixtures, ticks);
  const missing = fixtures.filter((f) => !withTick.has(f.id)).map((f) => f.id);
  const snaps: CloseQuote[] = [];
  for (let i = 0; i < missing.length; i += ID_CHUNK) {
    const ids = missing.slice(i, i + ID_CHUNK);
    snaps.push(...await pagedStrict(() => db.from("market_kickoff_snapshots").select(QUOTE_COLS).in("match_id", ids)
      .order("observed_at", { ascending: true }).order("id", { ascending: true }), max, "snapshots T-30"));
  }
  return closingPrices(fixtures, ticks, snaps);
}
