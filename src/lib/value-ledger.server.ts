/**
 * Paper value-betting ledger (`value_bets_paper`, migrations 0039/0041; pure
 * rules in engine/value-ledger.ts). Runs in the research job:
 *  1. record: for each official recorded pick still before kickoff, freeze the
 *     executable ask of the picked side from the Polymarket book read NOW
 *     (`live_book`, with the size offered at that ask), else the latest odds
 *     tick of the last 30 min; the quote frozen with the pick is no longer an
 *     entry (it could be many hours old: agents' review 2026-11-09). A bet also
 *     needs a tight book and agreement with the market (`flag` otherwise).
 *     Two policies per pick (migration 0055): `first_sight` (official, the one
 *     the banks read) and one `late_window` entry at T-90..T-30 min (comparison
 *     only, also refused with the line >= 2 pp against the pick). Both store the
 *     picked side's mid move since the pick was recorded (`line_move`; reference:
 *     last executable book <= 30 min before the pick, else the first one after it
 *     and before the entry, see `refFromTicks`);
 *  2. close: after kickoff, closing fair price from the last pre-start tick, CLV;
 *  3. settle: copy the official result of the pick (settled elsewhere) + P&L.
 * Nothing is wagered; the stake is a simulated 1/4 Kelly.
 */
import type { LocalFixture, QuoteResult } from "@/lib/polymarket/market-data";
import { pregameMarketFixture } from "@/lib/schedule-board";
import { kickoffDriftAccepted } from "@/lib/engine/forecast-integrity";
import { LATE_WINDOW_SAFETY_MS, MAX_QUOTE_AGE_MS, clv, closingFair, executableSide, inLateWindow, lineGuardApplies, lineMove, marketFair1, paperEntry, pickedSideProbability,
  policyOf, referenceMid, unitPnl, type BookSide, type EntryPolicy } from "@/lib/engine/value-ledger";

type Db = any;
// p11 leans ("lean") are official picks but NOT value bets: the paper ledger keeps the model tiers only
// (its DB trigger also requires model_p = inputs.probability1, which a form lean does not have).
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

/** Pure: the paper row for one pick from one book, or null when it is not executable.
 * `ref` = picked-side book midpoint when the pick was recorded (line movement; the line
 * guard flags only `late_window` entries, see engine `lineGuardApplies`). */
export function paperRow(o: { id: string; match_id: string; team1_id: string; team2_id: string; picked_team_id: string;
  basis: string; inputs?: any }, b: EntryBook, now: number,
  opts: { policy?: EntryPolicy; ref?: { mid: number; at: string } | null } = {}) {
  if (now - Date.parse(b.observedAt) > MAX_QUOTE_AGE_MS) return null;
  const p = pickedSideProbability(o);
  if (p === null) return null;
  const is1 = o.picked_team_id === o.team1_id;
  if (!is1 && o.picked_team_id !== o.team2_id) return null;
  const ex = executableSide(is1 ? b.s1 : b.s2);
  if (!ex) return null;
  const policy = opts.policy ?? "first_sight";
  const fair1 = marketFair1(b.s1, b.s2);
  const fair = fair1 === null ? null : is1 ? fair1 : 1 - fair1;
  // A reference counts only if observed no later than the entry book (forward refs: strictly before).
  const ref = opts.ref && Date.parse(opts.ref.at) <= Date.parse(b.observedAt) ? opts.ref : null;
  const move = ref ? lineMove(ref.mid, (ex.ask + ex.bid) / 2) : null;
  const e = paperEntry(p, ex.ask, { spread: ex.spread, marketFair: fair, lineMove: move, lineGuard: lineGuardApplies(policy) });
  if (!e) return null;
  // The other side of the same book (migration 0130, read by controlada-v3), only when it is the
  // executable side the recorded market_fair came from.
  const opp = fair === null ? null : executableSide(is1 ? b.s2 : b.s1);
  return { opinion_id: o.id, match_id: o.match_id, picked_team_id: o.picked_team_id, basis: o.basis, model_p: p,
    market_id: b.marketId, entry_ask: ex.ask, entry_bid: ex.bid, entry_observed_at: b.observedAt,
    entry_source: b.source, entry_ask_size: is1 ? b.size1 : b.size2, market_fair: fair, flag: e.flag ?? null,
    edge: e.edge, kelly_stake: e.kellyStake, would_bet: e.wouldBet, entry_policy: policy,
    line_ref_mid: move === null ? null : ref!.mid, line_ref_at: move === null ? null : ref!.at, line_move: move,
    entry_opp_ask: opp ? opp.ask : null, entry_opp_bid: opp ? opp.bid : null };
}

/** Before migration 0130 the `entry_opp_*` columns do not exist (PostgREST PGRST204): retry without them. */
export const missingOppColumns = (e: { message?: unknown; code?: unknown } | null | undefined) =>
  !!e && /entry_opp_(ask|bid)/.test(String(e.message ?? "")) && (e.code === "PGRST204" || /column/i.test(String(e.message ?? "")));
const withoutOpp = (rows: readonly Record<string, unknown>[]) =>
  rows.map(({ entry_opp_ask: _a, entry_opp_bid: _b, ...rest }) => rest);

/** Pure: line-movement reference of a pick (pre-registered 2026-11-09, round 2): the picked-side
 * midpoint of the latest tradeable, same-orientation, executable (spread <= 0,10) tick at most
 * MAX_QUOTE_AGE_MS BEFORE the recording; when there is none (the pick is usually recorded in the
 * same second the market opens, before any executable book), the FIRST executable book AFTER the
 * recording: the earliest such tick or the pick's own `first_sight` entry (`firstSight`), and only
 * if it was observed strictly before the entry being recorded (`entryAt`). A reference observed
 * after the pick is fine as long as it precedes the entry. */
export function refFromTicks(ticks: readonly Tick[], o: { team1_id: string; team2_id: string; picked_team_id: string; recorded_at: string },
  opts: { entryAt?: string | null; firstSight?: { mid: number; at: string } | null } = {}) {
  const rec = Date.parse(o.recorded_at);
  const usable = (t: Tick) => {
    if (!t.tradeable || t.team1_id !== o.team1_id || t.team2_id !== o.team2_id) return null;
    const side = sideOf(t, o.picked_team_id);
    const ex = side ? executableSide(side) : null;
    return ex ? { mid: (ex.ask + ex.bid) / 2, at: t.observed_at } : null;
  };
  const before = ticks.filter((t) => Date.parse(t.observed_at) <= rec && rec - Date.parse(t.observed_at) <= MAX_QUOTE_AGE_MS)
    .sort((x, y) => Date.parse(y.observed_at) - Date.parse(x.observed_at));
  for (const t of before) { const r = usable(t); if (r) return r; }
  const entry = opts.entryAt ? Date.parse(opts.entryAt) : NaN;
  if (!Number.isFinite(entry)) return null;
  const inForward = (at: string) => { const x = Date.parse(at); return x > rec && x < entry; };
  const cands: { mid: number; at: string }[] = [];
  for (const t of ticks) { if (!inForward(t.observed_at)) continue; const r = usable(t); if (r) cands.push(r); }
  const fs = opts.firstSight;
  if (fs && inForward(fs.at) && fs.mid > 0 && fs.mid < 1) cands.push(fs);
  cands.sort((x, y) => Date.parse(x.at) - Date.parse(y.at));
  return cands[0] ?? null;
}

/** Pure: picked-side midpoint of a recorded `first_sight` entry (executable by construction), or null. */
export function firstSightRef(r: { entry_ask?: unknown; entry_bid?: unknown; entry_observed_at?: unknown } | null | undefined) {
  if (!r || typeof r.entry_observed_at !== "string") return null;
  const ex = executableSide({ ask: num(r.entry_ask), bid: num(r.entry_bid) });
  return ex ? { mid: (ex.ask + ex.bid) / 2, at: r.entry_observed_at } : null;
}

/** Pure: which entry policies an opinion still needs now (first sight always; the late
 * window once, only while the real kickoff is 30-90 min away). */
export function policiesDue(have: ReadonlySet<EntryPolicy>, kickoff: number, now: number): EntryPolicy[] {
  const out: EntryPolicy[] = [];
  if (!have.has("first_sight")) out.push("first_sight");
  if (!have.has("late_window") && inLateWindow(kickoff, now, LATE_WINDOW_SAFETY_MS)) out.push("late_window");
  return out;
}

export async function recordPaperBets(db: Db, now = Date.now()): Promise<number> {
  const { data: ops, error } = await db.from("pregame_opinions")
    .select("id,match_id,team1_id,team2_id,picked_team_id,basis,inputs,recorded_at,scheduled_at")
    .eq("kind", "recorded_model").in("basis", OFFICIAL).eq("outcome", "pending").not("picked_team_id", "is", null)
    .gt("scheduled_at", new Date(now - 6 * 3600_000).toISOString()).order("scheduled_at", { ascending: true }).limit(300);
  if (error) throw error;
  if (!ops?.length) return 0;
  const ids = ops.map((o: any) => o.id);
  const { data: done, error: dErr } = await db.from("value_bets_paper").select("opinion_id,entry_policy,entry_ask,entry_bid,entry_observed_at").in("opinion_id", ids);
  if (dErr) throw dErr;
  const have = new Map<string, Set<EntryPolicy>>();
  const firstSightOf = new Map<string, { mid: number; at: string }>();
  for (const r of done ?? []) {
    const s = have.get(r.opinion_id) ?? new Set<EntryPolicy>();
    s.add(policyOf(r));
    have.set(r.opinion_id, s);
    const fs = policyOf(r) === "first_sight" ? firstSightRef(r) : null;
    if (fs) firstSightOf.set(r.opinion_id, fs);
  }
  // Opinions still missing a policy (the late window is decided below on the fixture's real kickoff).
  const todo = ops.filter((o: any) => (have.get(o.id)?.size ?? 0) < 2);
  if (!todo.length) return 0;
  const { data: ms, error: mErr } = await db.from("matches")
    .select("id,status,scheduled_at,fetched_at,live_updated_at,format,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)")
    .in("id", [...new Set(todo.map((o: any) => o.match_id))]);
  if (mErr) throw mErr;
  // Upcoming or a PandaScore-confirmed reschedule (schedule-board rule), still before kickoff.
  const live = new Map<string, any>((ms ?? []).filter((m: any) => pregameMarketFixture(m, now) && m.scheduled_at &&
    Date.parse(m.scheduled_at) > now + 60_000).map((m: any) => [m.id, m]));
  // The pick must describe the same pairing as the fixture (orientation by id), a moved
  // kickoff must stay inside the pick's drift tolerance (else the pick is void anyway; a
  // later run still enters it if the time comes back), and it must still need an entry now.
  const dueOf = new Map<string, EntryPolicy[]>();
  const open = todo.filter((o: any) => {
    const m = live.get(o.match_id);
    if (!m || m.team1_id !== o.team1_id || m.team2_id !== o.team2_id) return false;
    if (!kickoffDriftAccepted(o.scheduled_at, m.scheduled_at, o.recorded_at)) return false;
    const due = policiesDue(have.get(o.id) ?? new Set(), Date.parse(m.scheduled_at), now);
    if (due.length) dueOf.set(o.id, due);
    return due.length > 0;
  });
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
  const rows: any[] = [];
  for (const o of open) {
    const b = books.get(o.match_id);
    if (!b) continue;
    // Line movement reference: the quote frozen with the pick, else the last executable tick
    // <= 30 min before the recording, else the first executable book after it (tick or the
    // pick's first-sight entry) observed before this entry (refFromTicks).
    let ref = referenceMid(o.inputs);
    if (!ref && o.recorded_at) {
      const rec = Date.parse(o.recorded_at);
      const cols = "match_id,market_id,observed_at,team1_id,team2_id,team1_ask,team1_bid,team2_ask,team2_bid,tradeable";
      const { data: rt, error: rErr } = await db.from("polymarket_odds_ticks").select(cols)
        .eq("match_id", o.match_id).lte("observed_at", new Date(rec).toISOString())
        .gte("observed_at", new Date(rec - MAX_QUOTE_AGE_MS).toISOString()).order("observed_at", { ascending: false }).limit(4);
      if (rErr) throw rErr;
      let all = (rt ?? []) as Tick[];
      if (!refFromTicks(all, o) && Date.parse(b.observedAt) > rec) {
        const { data: ft, error: fErr } = await db.from("polymarket_odds_ticks").select(cols)
          .eq("match_id", o.match_id).eq("tradeable", true).gt("observed_at", new Date(rec).toISOString())
          .lt("observed_at", b.observedAt).order("observed_at", { ascending: true }).limit(8);
        if (fErr) throw fErr;
        all = [...all, ...((ft ?? []) as Tick[])];
      }
      ref = refFromTicks(all, o, { entryAt: b.observedAt, firstSight: firstSightOf.get(o.id) ?? null });
    }
    for (const policy of dueOf.get(o.id) ?? []) {
      const r = paperRow(o, b, now, { policy, ref });
      if (r) rows.push(r);
    }
  }
  if (!rows.length) return 0;
  // Official first-sight rows first; the comparison rows apart, so a late-window refusal by the DB
  // (window edge, kickoff moved meanwhile) can never cost an official entry.
  let written = 0;
  for (const policy of ["first_sight", "late_window"] as const) {
    const part = rows.filter((r) => r.entry_policy === policy);
    if (!part.length) continue;
    let { data: ins, error: iErr } = await db.from("value_bets_paper")
      .upsert(part, { onConflict: "opinion_id,entry_policy", ignoreDuplicates: true }).select("id");
    if (iErr && missingOppColumns(iErr)) {
      ({ data: ins, error: iErr } = await db.from("value_bets_paper")
        .upsert(withoutOpp(part), { onConflict: "opinion_id,entry_policy", ignoreDuplicates: true }).select("id"));
    }
    if (iErr) {
      if (policy === "late_window" && /value_bet_paper_(outside_late_window|after_kickoff|stale_quote)/.test(String(iErr.message))) {
        console.warn("[apostas_papel] late-window entry refused, retried next run", iErr.message);
        continue;
      }
      throw iErr;
    }
    written += (ins ?? []).length;
  }
  return written;
}

/** Closing tick must be at most this long before the real start (auditor review 2026-11-09). */
export const CLOSE_MAX_GAP_MS = 30 * 60_000;

/** Pure: is this tick a valid close for an entry? Strictly after the entry (the
 * entry's own tick is not a close), before the real start and at most
 * CLOSE_MAX_GAP_MS before it. Mirrored by `guard_value_bet_paper` (migration 0057). */
export function validClosingTick(observedAt: string, entryObservedAt: string, kickoff: number): boolean {
  const t = Date.parse(observedAt), e = Date.parse(entryObservedAt);
  return Number.isFinite(t) && Number.isFinite(e) && t > e && t < kickoff && kickoff - t <= CLOSE_MAX_GAP_MS;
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
