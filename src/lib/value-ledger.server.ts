/**
 * Paper value-betting ledger (`value_bets_paper`, migration 0039; pure rules in
 * engine/value-ledger.ts). Runs in the research job:
 *  1. record: for each official recorded pick still before kickoff, freeze the
 *     executable ask of the picked side: the quote captured with the pick when
 *     its book was sane, else the latest odds tick of the last 30 min;
 *  2. close: after kickoff, closing fair price from the last pre-start tick, CLV;
 *  3. settle: copy the official result of the pick (settled elsewhere) + P&L.
 * Nothing is wagered; the stake is a simulated 1/4 Kelly.
 */
import { clv, closingFair, executableSide, paperEntry, pickedSideProbability, unitPnl } from "@/lib/engine/value-ledger";

type Db = any;
const OFFICIAL = ["model", "moderate", "consensus", "ml", "ensemble"];
const TICK_FRESH_MS = 30 * 60_000;

type Tick = { match_id: string; market_id: string; observed_at: string; team1_id: string; team2_id: string;
  team1_ask: number | null; team1_bid: number | null; team2_ask: number | null; team2_bid: number | null; tradeable: boolean };

function sideOf(t: Tick, picked: string) {
  if (picked === t.team1_id) return { ask: num(t.team1_ask), bid: num(t.team1_bid) };
  if (picked === t.team2_id) return { ask: num(t.team2_ask), bid: num(t.team2_bid) };
  return null;
}
const num = (x: unknown) => (x === null || x === undefined ? null : Number(x));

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
  const { data: ms, error: mErr } = await db.from("matches").select("id,status,scheduled_at")
    .in("id", [...new Set(todo.map((o: any) => o.match_id))]);
  if (mErr) throw mErr;
  const live = new Map<string, any>((ms ?? []).filter((m: any) => m.status === "upcoming" && m.scheduled_at &&
    Date.parse(m.scheduled_at) > now + 60_000).map((m: any) => [m.id, m]));
  const open = todo.filter((o: any) => live.has(o.match_id));
  if (!open.length) return 0;
  const { data: ticks, error: tErr } = await db.from("polymarket_odds_ticks")
    .select("match_id,market_id,observed_at,team1_id,team2_id,team1_ask,team1_bid,team2_ask,team2_bid,tradeable")
    .in("match_id", open.map((o: any) => o.match_id)).gte("observed_at", new Date(now - TICK_FRESH_MS).toISOString())
    .order("observed_at", { ascending: false });
  if (tErr) throw tErr;
  const latest = new Map<string, Tick>();
  for (const t of (ticks ?? []) as Tick[]) if (t.tradeable && !latest.has(t.match_id)) latest.set(t.match_id, t);
  const rows: any[] = [];
  for (const o of open) {
    const p = pickedSideProbability(o);
    if (p === null) continue;
    let entry: { ask: number; bid: number; observedAt: string; marketId: string; source: "pick_quote" | "odds_tick" } | null = null;
    const q = o.inputs?.referenceQuote;
    if (q && q.tradeable && typeof q.capturedAt === "string" && typeof q.marketId === "string") {
      const ex = executableSide({ ask: num(q.bestAsk), bid: num(q.bestBid) });
      if (ex) entry = { ask: ex.ask, bid: ex.bid, observedAt: q.capturedAt, marketId: q.marketId, source: "pick_quote" };
    }
    if (!entry) {
      const t = latest.get(o.match_id);
      const side = t ? sideOf(t, o.picked_team_id) : null;
      const ex = side ? executableSide(side) : null;
      if (t && ex) entry = { ask: ex.ask, bid: ex.bid, observedAt: t.observed_at, marketId: t.market_id, source: "odds_tick" };
    }
    if (!entry) continue;
    const e = paperEntry(p, entry.ask);
    if (!e) continue;
    rows.push({ opinion_id: o.id, match_id: o.match_id, picked_team_id: o.picked_team_id, basis: o.basis, model_p: p,
      market_id: entry.marketId, entry_ask: entry.ask, entry_bid: entry.bid, entry_observed_at: entry.observedAt,
      entry_source: entry.source, edge: e.edge, kelly_stake: e.kellyStake, would_bet: e.wouldBet });
  }
  if (!rows.length) return 0;
  const { data: ins, error: iErr } = await db.from("value_bets_paper")
    .upsert(rows, { onConflict: "opinion_id", ignoreDuplicates: true }).select("id");
  if (iErr) throw iErr;
  return (ins ?? []).length;
}

/** After kickoff: closing fair price of the picked side from the last tick before the real start. */
export async function closePaperBets(db: Db, now = Date.now()): Promise<number> {
  const { data: open, error } = await db.from("value_bets_paper").select("id,match_id,picked_team_id,entry_ask")
    .is("closing_fair", null).limit(300);
  if (error) throw error;
  if (!open?.length) return 0;
  const { data: ms, error: mErr } = await db.from("matches").select("id,status,scheduled_at")
    .in("id", [...new Set(open.map((r: any) => r.match_id))]);
  if (mErr) throw mErr;
  const started = new Map<string, number>();
  for (const m of ms ?? []) {
    const k = Date.parse(m.scheduled_at ?? "");
    if (Number.isFinite(k) && m.status !== "upcoming" && m.status !== "postponed" && k <= now) started.set(m.id, k);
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
