/**
 * Paper value-betting ledger (`value_bets_paper`, migrations 0039/0041; pure
 * rules in engine/value-ledger.ts). Runs in the research job:
 *  1. record: for each official recorded pick still before kickoff, freeze the
 *     executable ask of the picked side from the Polymarket book read NOW
 *     (`live_book`, with the size offered at that ask), else the latest odds
 *     tick of the last 30 min; the quote frozen with the pick is no longer an
 *     entry (it could be many hours old: agents' review 2026-11-09). A bet also
 *     needs a tight book and agreement with the market (`flag` otherwise);
 *  2. close: after kickoff, closing fair price from the last pre-start tick, CLV;
 *  3. settle: copy the official result of the pick (settled elsewhere) + P&L.
 * Nothing is wagered; the stake is a simulated 1/4 Kelly.
 */
import type { LocalFixture, QuoteResult } from "@/lib/polymarket/market-data";
import { pregameMarketFixture } from "@/lib/schedule-board";
import { kickoffDriftAccepted } from "@/lib/engine/forecast-integrity";
import { MAX_QUOTE_AGE_MS, clv, closingFair, executableSide, marketFair1, paperEntry, pickedSideProbability, unitPnl, type BookSide } from "@/lib/engine/value-ledger";

type Db = any;
const OFFICIAL = ["model", "moderate", "consensus", "ml", "ensemble"];

type Tick = { match_id: string; market_id: string; observed_at: string; team1_id: string; team2_id: string;
  team1_ask: number | null; team1_bid: number | null; team2_ask: number | null; team2_bid: number | null; tradeable: boolean };

function sideOf(t: Tick, picked: string) {
  if (picked === t.team1_id) return { ask: num(t.team1_ask), bid: num(t.team1_bid) };
  if (picked === t.team2_id) return { ask: num(t.team2_ask), bid: num(t.team2_bid) };
  return null;
}
const num = (x: unknown) => (x === null || x === undefined ? null : Number(x));

export type EntryBook = { s1: BookSide; s2: BookSide; observedAt: string; marketId: string;
  source: "live_book" | "odds_tick"; size1: number | null; size2: number | null };

/** Pure: a live CLOB quote -> both book sides oriented to the fixture's team1/team2. */
export function bookFromQuote(q: QuoteResult | undefined, kickoff: string): EntryBook | null {
  if (!q || q.status !== "open" || q.resolved || !q.tradeable || !q.team1 || !q.team2) return null;
  if (!(Date.parse(q.capturedAt) < Date.parse(kickoff))) return null;
  return { s1: { ask: q.team1.ask, bid: q.team1.bid }, s2: { ask: q.team2.ask, bid: q.team2.bid },
    observedAt: q.capturedAt, marketId: q.marketId, source: "live_book",
    size1: Number.isFinite(q.team1.askSize) ? q.team1.askSize : null, size2: Number.isFinite(q.team2.askSize) ? q.team2.askSize : null };
}

/** Pure: the paper row for one pick from one book, or null when it is not executable. */
export function paperRow(o: { id: string; match_id: string; team1_id: string; team2_id: string; picked_team_id: string;
  basis: string; inputs?: any }, b: EntryBook, now: number) {
  if (now - Date.parse(b.observedAt) > MAX_QUOTE_AGE_MS) return null;
  const p = pickedSideProbability(o);
  if (p === null) return null;
  const is1 = o.picked_team_id === o.team1_id;
  if (!is1 && o.picked_team_id !== o.team2_id) return null;
  const ex = executableSide(is1 ? b.s1 : b.s2);
  if (!ex) return null;
  const fair1 = marketFair1(b.s1, b.s2);
  const fair = fair1 === null ? null : is1 ? fair1 : 1 - fair1;
  const e = paperEntry(p, ex.ask, { spread: ex.spread, marketFair: fair });
  if (!e) return null;
  return { opinion_id: o.id, match_id: o.match_id, picked_team_id: o.picked_team_id, basis: o.basis, model_p: p,
    market_id: b.marketId, entry_ask: ex.ask, entry_bid: ex.bid, entry_observed_at: b.observedAt,
    entry_source: b.source, entry_ask_size: is1 ? b.size1 : b.size2, market_fair: fair, flag: e.flag ?? null,
    edge: e.edge, kelly_stake: e.kellyStake, would_bet: e.wouldBet };
}

export async function recordPaperBets(db: Db, now = Date.now()): Promise<number> {
  const { data: ops, error } = await db.from("pregame_opinions")
    .select("id,match_id,team1_id,team2_id,picked_team_id,basis,inputs,recorded_at,scheduled_at")
    .eq("kind", "recorded_model").in("basis", OFFICIAL).eq("outcome", "pending").not("picked_team_id", "is", null)
    .gt("scheduled_at", new Date(now - 6 * 3600_000).toISOString()).order("scheduled_at", { ascending: true }).limit(300);
  if (error) throw error;
  if (!ops?.length) return 0;
  const ids = ops.map((o: any) => o.id);
  const { data: done, error: dErr } = await db.from("value_bets_paper").select("opinion_id").in("opinion_id", ids);
  if (dErr) throw dErr;
  const have = new Set((done ?? []).map((r: any) => r.opinion_id));
  const todo = ops.filter((o: any) => !have.has(o.id));
  if (!todo.length) return 0;
  const { data: ms, error: mErr } = await db.from("matches")
    .select("id,status,scheduled_at,fetched_at,live_updated_at,format,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)")
    .in("id", [...new Set(todo.map((o: any) => o.match_id))]);
  if (mErr) throw mErr;
  // Upcoming or a PandaScore-confirmed reschedule (schedule-board rule), still before kickoff.
  const live = new Map<string, any>((ms ?? []).filter((m: any) => pregameMarketFixture(m, now) && m.scheduled_at &&
    Date.parse(m.scheduled_at) > now + 60_000).map((m: any) => [m.id, m]));
  // The pick must describe the same pairing as the fixture (orientation by id), and a moved
  // kickoff must stay inside the pick's drift tolerance (else the pick is void anyway; a later
  // run still enters it if the time comes back).
  const open = todo.filter((o: any) => { const m = live.get(o.match_id); return m && m.team1_id === o.team1_id && m.team2_id === o.team2_id &&
    kickoffDriftAccepted(o.scheduled_at, m.scheduled_at, o.recorded_at); });
  if (!open.length) return 0;
  const books = new Map<string, EntryBook>();
  const fixtures = [...new Set<string>(open.map((o: any) => o.match_id))].map((id) => live.get(id))
    .filter((m: any) => m.team1?.name && m.team2?.name);
  if (fixtures.length) {
    try {
      const { getPolymarketQuotesForFixtures } = await import("@/lib/polymarket/market-data.server");
      const { quotes } = await getPolymarketQuotesForFixtures(fixtures.map((m: any): LocalFixture => ({ id: m.id,
        team1Name: m.team1.name, team2Name: m.team2.name, scheduledAt: m.scheduled_at,
        format: String(m.format ?? "").toUpperCase(), status: "upcoming" })));
      for (const m of fixtures) { const b = bookFromQuote(quotes[m.id], m.scheduled_at); if (b) books.set(m.id, b); }
    } catch (e) {
      console.warn("[apostas_papel] live book unavailable, using recent ticks", e instanceof Error ? e.message : e);
    }
  }
  const missing = open.map((o: any) => o.match_id).filter((id: string) => !books.has(id));
  if (missing.length) {
    const { data: ticks, error: tErr } = await db.from("polymarket_odds_ticks")
      .select("match_id,market_id,observed_at,team1_id,team2_id,team1_ask,team1_bid,team2_ask,team2_bid,tradeable")
      .in("match_id", [...new Set(missing)]).gte("observed_at", new Date(now - MAX_QUOTE_AGE_MS).toISOString())
      .order("observed_at", { ascending: false });
    if (tErr) throw tErr;
    for (const t of (ticks ?? []) as Tick[]) {
      const m = live.get(t.match_id);
      if (!t.tradeable || books.has(t.match_id) || !m || t.team1_id !== m.team1_id || t.team2_id !== m.team2_id) continue;
      books.set(t.match_id, { s1: sideOf(t, t.team1_id)!, s2: sideOf(t, t.team2_id)!, observedAt: t.observed_at,
        marketId: t.market_id, source: "odds_tick", size1: null, size2: null });
    }
  }
  const rows = open.flatMap((o: any) => { const b = books.get(o.match_id); const r = b ? paperRow(o, b, now) : null; return r ? [r] : []; });
  if (!rows.length) return 0;
  const { data: ins, error: iErr } = await db.from("value_bets_paper")
    .upsert(rows, { onConflict: "opinion_id", ignoreDuplicates: true }).select("id");
  if (iErr) throw iErr;
  return (ins ?? []).length;
}

/** Closing tick must be at most this long before the real start (auditor review 2026-11-09). */
export const CLOSE_MAX_GAP_MS = 30 * 60_000;

/** Pure: is this tick a valid close for an entry? After the entry, before the real
 * start and at most CLOSE_MAX_GAP_MS before it. */
export function validClosingTick(observedAt: string, entryObservedAt: string, kickoff: number): boolean {
  const t = Date.parse(observedAt), e = Date.parse(entryObservedAt);
  return Number.isFinite(t) && Number.isFinite(e) && t >= e && t < kickoff && kickoff - t <= CLOSE_MAX_GAP_MS;
}

/** After kickoff: closing fair price of the picked side from the last valid tick before the
 * real start. Cancelled or postponed fixtures are never closed (they settle void). */
export async function closePaperBets(db: Db, now = Date.now()): Promise<number> {
  // Only the last 7 days, newest first: entries that can never close (cancelled, postponed,
  // no tick near the start) must not pile up and starve new ones (bankroll review 2026-11-09).
  const { data: open, error } = await db.from("value_bets_paper").select("id,match_id,picked_team_id,entry_ask,entry_observed_at")
    .is("closing_fair", null).gte("recorded_at", new Date(now - 7 * 86400_000).toISOString())
    .order("recorded_at", { ascending: false }).limit(300);
  if (error) throw error;
  if (!open?.length) return 0;
  const { data: ms, error: mErr } = await db.from("matches").select("id,status,scheduled_at")
    .in("id", [...new Set(open.map((r: any) => r.match_id))]);
  if (mErr) throw mErr;
  const started = new Map<string, number>();
  for (const m of ms ?? []) {
    const k = Date.parse(m.scheduled_at ?? "");
    if (Number.isFinite(k) && ["live", "finished"].includes(m.status) && k <= now) started.set(m.id, k);
  }
  let closed = 0;
  for (const r of open) {
    const kick = started.get(r.match_id);
    if (kick === undefined) continue;
    const { data: ts, error: tErr } = await db.from("polymarket_odds_ticks")
      .select("observed_at,team1_id,team2_id,team1_ask,team1_bid,team2_ask,team2_bid,tradeable,match_id,market_id")
      .eq("match_id", r.match_id).lt("observed_at", new Date(kick).toISOString())
      .order("observed_at", { ascending: false }).limit(12);
    if (tErr) throw tErr;
    for (const t of (ts ?? []) as Tick[]) {
      if (!validClosingTick(t.observed_at, r.entry_observed_at, kick)) continue;
      const side = t.tradeable ? sideOf(t, r.picked_team_id) : null;
      const fair = side ? closingFair(side) : null;
      if (fair === null) continue;
      const { data: up, error: uErr } = await db.from("value_bets_paper")
        .update({ closing_fair: fair, closing_observed_at: t.observed_at, clv: clv(Number(r.entry_ask), fair) })
        .eq("id", r.id).is("closing_fair", null).select("id");
      if (uErr) throw uErr;
      closed += (up ?? []).length;
      break;
    }
  }
  return closed;
}

/** Copy the official result of the pick (settled by settlePregameOpinions). */
export async function settlePaperBets(db: Db): Promise<number> {
  const { data: open, error } = await db.from("value_bets_paper").select("id,opinion_id,entry_ask").is("outcome", null).limit(500);
  if (error) throw error;
  if (!open?.length) return 0;
  const { data: ops, error: oErr } = await db.from("pregame_opinions").select("id,outcome")
    .in("id", open.map((r: any) => r.opinion_id)).in("outcome", ["won", "lost", "void"]);
  if (oErr) throw oErr;
  const res = new Map<string, "won" | "lost" | "void">((ops ?? []).map((o: any) => [o.id, o.outcome]));
  let settled = 0;
  for (const r of open) {
    const out = res.get(r.opinion_id);
    if (!out) continue;
    const { data: up, error: uErr } = await db.from("value_bets_paper")
      .update({ outcome: out, unit_pnl: unitPnl(out, Number(r.entry_ask)), settled_at: new Date().toISOString() })
      .eq("id", r.id).is("outcome", null).select("id");
    if (uErr) throw uErr;
    settled += (up ?? []).length;
  }
  return settled;
}
